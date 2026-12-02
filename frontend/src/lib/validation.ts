// Same rules as the database (see 0002_customer_checkout.sql) so customers get feedback before submitting.
export const isValidPhone = (value: string) => /^\+?[0-9][0-9 ()-]{6,19}$/.test(value.trim())
export const isValidEmail = (value: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim()) && value.trim().length <= 254
export const MIN_PASSWORD_LENGTH = 8
