import { createContext } from 'react'

export const CartContext = createContext(null)
export const ThemeContext = createContext(null)

const priceFormatter = new Intl.NumberFormat('ru-RU', {
	style: 'currency',
	currency: 'RUB',
	maximumFractionDigits: 0,
})

export const formatPrice = (price) => priceFormatter.format(price)
