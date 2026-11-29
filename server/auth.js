import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'

const deriveKey = promisify(scrypt)
const cookieName = 'replay_session'
const sessionSeconds = 60 * 60 * 24 * 7
const dummySalt = randomBytes(16)
const dummyHash = Buffer.alloc(64)

function readSession(request) {
	const cookie = request.headers.cookie?.match(/(?:^|;\s*)replay_session=([a-f0-9]{64})(?:;|$)/)
	return cookie ? createHash('sha256').update(cookie[1]).digest('hex') : null
}

function sessionCookie(request, token, maxAge) {
	const secure = request.socket.encrypted ? '; Secure' : ''
	return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}

function send(response, status, body, cookie) {
	response.setHeader('Cache-Control', 'no-store')
	if (cookie) response.setHeader('Set-Cookie', cookie)

	response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
	response.end(JSON.stringify(body))
}

function openStore() {
	const file = resolve(process.env.REPLAY_DB_PATH ?? '.replay-data/accounts.sqlite')
	mkdirSync(dirname(file), { recursive: true })

	const database = new DatabaseSync(file)
	database.exec(`
		CREATE TABLE IF NOT EXISTS accounts (
			email TEXT PRIMARY KEY,
			salt BLOB NOT NULL,
			password_hash BLOB NOT NULL
		);
		CREATE TABLE IF NOT EXISTS sessions (
			token_hash TEXT PRIMARY KEY,
			email TEXT NOT NULL REFERENCES accounts(email),
			expires_at INTEGER NOT NULL
		);
	`)

	return {
		findAccount: database.prepare('SELECT salt, password_hash FROM accounts WHERE email = ?'),
		insertAccount: database.prepare('INSERT OR IGNORE INTO accounts VALUES (?, ?, ?)'),
		findSession: database.prepare('SELECT email FROM sessions WHERE token_hash = ? AND expires_at > ?'),
		insertSession: database.prepare('INSERT INTO sessions VALUES (?, ?, ?)'),
		deleteSession: database.prepare('DELETE FROM sessions WHERE token_hash = ?'),
		deleteExpired: database.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
		close: () => database.close(),
	}
}

export default function replayAuth() {
	function install(server) {
		let store
		const attempts = new Map()
		const limitWindow = 60_000
		let resetAt = Date.now() + limitWindow

		server.httpServer?.once('close', () => store?.close())
		server.middlewares.use('/api/auth', async (request, response) => {
			const path = request.url.split('?')[0]

			try {
				if (request.method === 'GET' && path === '/session') {
					store ??= openStore()
					const session = store.findSession.get(readSession(request), Date.now())
					return send(response, session ? 200 : 401, { user: session ? { email: session.email } : null })
				}

				if (request.method !== 'POST' || !['/login', '/register', '/logout'].includes(path)) {
					return send(response, 404, { error: 'Маршрут не найден.' })
				}

				if (request.headers['sec-fetch-site'] === 'cross-site' ||
					!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
					return send(response, 415, { error: 'Неподдерживаемый запрос.' })
				}

				store ??= openStore()

				if (path === '/logout') {
					store.deleteSession.run(readSession(request))
					return send(response, 200, { user: null }, sessionCookie(request, '', 0))
				}

				const now = Date.now()
				if (now >= resetAt) {
					attempts.clear()
					resetAt = now + limitWindow
				}

				const address = request.socket.remoteAddress
				const count = attempts.get(address) ?? 0
				if (count >= 12) {
					response.setHeader('Retry-After', String(Math.ceil((resetAt - now) / 1000)))
					return send(response, 429, { error: 'Слишком много попыток. Попробуйте через минуту.' })
				}

				attempts.set(address, count + 1)

				request.setEncoding('utf8')
				let body = ''
				for await (const part of request.iterator({ destroyOnReturn: false })) {
					body += part
					if (body.length > 4096) {
						request.resume()
						return send(response, 413, { error: 'Запрос слишком большой.' })
					}
				}

				let credentials
				try {
					credentials = JSON.parse(body)
				} catch {
					return send(response, 400, { error: 'Некорректный запрос.' })
				}

				const email = typeof credentials?.email === 'string' ? credentials.email.trim().toLowerCase() : ''
				const password = credentials?.password
				if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
					typeof password !== 'string' || password.length < 8 || password.length > 128) {
					return send(response, 400, { error: 'Укажите корректный email и пароль длиной от 8 до 128 символов.' })
				}

				if (path === '/register') {
					const salt = randomBytes(16)
					const hash = await deriveKey(password, salt, 64)
					if (!store.insertAccount.run(email, salt, hash).changes) {
						return send(response, 409, { error: 'Аккаунт с этим email уже существует.' })
					}
				} else {
					const account = store.findAccount.get(email)
					const hash = await deriveKey(password, account?.salt ?? dummySalt, 64)
					if (!timingSafeEqual(hash, account?.password_hash ?? dummyHash) || !account) {
						return send(response, 401, { error: 'Неверный email или пароль.' })
					}
				}

				const token = randomBytes(32).toString('hex')
				const tokenHash = createHash('sha256').update(token).digest('hex')
				const signedInAt = Date.now()

				store.deleteExpired.run(signedInAt)
				store.deleteSession.run(readSession(request))
				store.insertSession.run(tokenHash, email, signedInAt + sessionSeconds * 1000)

				send(response, path === '/register' ? 201 : 200, { user: { email } }, sessionCookie(request, token, sessionSeconds))
			} catch {
				if (!response.destroyed) send(response, 500, { error: 'Сервис входа временно недоступен.' })
			}
		})
	}

	return {
		name: 'replay-auth',
		configureServer: install,
		configurePreviewServer: install,
	}
}
