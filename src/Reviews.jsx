import { Link } from 'react-router'
import { fetchApi } from './api.js'
import { useAction, useResource } from './requests.js'

// keep reviews scoped to the service URL and publish through the signed-in session
export function ServiceReviews({ slug, account, sessionError }) {
	const path = 'services/' + encodeURIComponent(slug) + '/reviews'
	const resource = useResource(path)
	const action = useAction()

	async function submit(event) {
		event.preventDefault()
		const form = event.currentTarget
		const fields = new FormData(form)
		const rating = Number(fields.get('rating'))
		const comment = fields.get('comment').trim()

		if (!Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length < 3 || comment.length > 1200) {
			action.setError('Выберите оценку и напишите от 3 до 1200 символов.')
			return
		}

		const saved = await action.run(async () => {
			const reviews = await fetchApi(path, { method: 'POST', body: { rating, comment } })
			resource.replace(reviews)
		})

		if (saved) form.reset()
	}

	return (
		<section className="workshop-panel" aria-label="Отзывы">
			<h2>Отзывы</h2>
			{resource.error && <div className="catalog-status"><p role="alert">{resource.error}</p><button className="quiet-button" onClick={resource.retry}>Повторить</button></div>}
			{!resource.error && !resource.data && <p role="status">Загружаем отзывы…</p>}
			{resource.data?.length === 0 && <p>У этой услуги пока нет отзывов.</p>}
			{resource.data?.length > 0 && (
				<ul className="workshop-list">
					{resource.data.map((review, index) => (
						<li key={index}>
							<strong>{review.author}</strong><span className="review-rating">{review.rating} / 5</span>
							<p>{review.comment}</p>
						</li>
					))}
				</ul>
			)}
			{sessionError && <p role="alert">Не удалось проверить сеанс. <Link to="/login">Войти ↗</Link></p>}
			{account === undefined && <p role="status">Проверяем сеанс…</p>}
			{account === null && !sessionError && <p><Link className="quiet-button" to="/login" state={{ returnTo: '/services/' + slug }}>Войти и оставить отзыв</Link></p>}
			{account && (
				<form className="account-form" onSubmit={submit} aria-busy={action.pending}>
					<h3>Оставить отзыв</h3>
					<label>Оценка
						<select name="rating" defaultValue="" required>
							<option value="" disabled>Выберите оценку</option>
							{[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} / 5</option>)}
						</select>
					</label>
					<label>Комментарий <textarea name="comment" rows={4} minLength={3} maxLength={1200} required /></label>
					{action.error && <p className="account-error" role="alert">{action.error}</p>}
					<button className="action-button" type="submit" disabled={action.pending || !resource.data}>{action.pending ? 'Публикуем…' : 'Опубликовать'}</button>
				</form>
			)}
		</section>
	)
}
