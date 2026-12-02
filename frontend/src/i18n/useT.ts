import { useCallback } from 'react'
import { useStore } from '../context/StoreContext'
import { t, type MessageKey } from './translations'

/** Translation function bound to the customer's current language. */
export function useT() {
  const { locale } = useStore()
  return useCallback((key: MessageKey, vars?: Record<string, string | number>) => t(locale, key, vars), [locale])
}

export type Translate = ReturnType<typeof useT>
