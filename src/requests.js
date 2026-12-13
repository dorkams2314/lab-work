import { useEffect, useRef, useState } from 'react'
import { fetchApi } from './api.js'

// cancel reads when a route changes so a late response cannot replace newer data
export function useResource(path) {
	const [result, setResult] = useState({ path: null })
	const [attempt, setAttempt] = useState(0)

	useEffect(() => {
		if (!path) return

		const controller = new AbortController()

		fetchApi(path, { signal: controller.signal }).then(
			(data) => {
				if (!controller.signal.aborted) setResult({ path, data })
			},
			(error) => {
				if (!controller.signal.aborted) setResult({ path, error: error.message })
			},
		)

		return () => controller.abort()
	}, [path, attempt])

	return {
		data: result.path === path ? result.data : undefined,
		error: result.path === path ? result.error : undefined,
		retry: () => {
			setResult({ path: null })
			setAttempt((current) => current + 1)
		},
		replace: (data) => setResult({ path, data }),
	}
}

export function useAction() {
	const [pending, setPending] = useState(false)
	const [error, setError] = useState('')
	const active = useRef(false)

	async function run(action) {
		if (active.current) return false

		active.current = true
		setPending(true)
		setError('')

		try {
			await action()
			return true
		} catch (error) {
			setError(error.message)
			return false
		} finally {
			active.current = false
			setPending(false)
		}
	}

	return { pending, error, setError, run }
}
