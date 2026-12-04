import { Capacitor, registerPlugin } from '@capacitor/core'

export type TransactionKind = 'expense' | 'income'
export type Category = { id: number; kind: TransactionKind; name: string }
export type Transaction = { id: number; kind: TransactionKind; amount_cents: number; category: string; transaction_date: string; note: string }
export type TransactionInput = { kind: TransactionKind; amount: string; category: string; transaction_date: string; note: string }
export type Summary = { income_cents: string; expense_cents: string; balance_cents: string; categories: { category: string; amount_cents: string }[] }

type NativeLedger = { execute(options: { operation: string; [key: string]: unknown }): Promise<{ data: unknown }> }
const native = registerPlugin<NativeLedger>('Ledger')

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } })
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
    throw new Error('无法连接后端，请检查服务是否运行')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(typeof body?.detail === 'string' ? body.detail : '操作失败，请稍后重试')
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

async function call<T>(operation: string, args: Record<string, unknown>, url: string, options?: RequestInit): Promise<T> {
  if (Capacitor.isNativePlatform()) return (await native.execute({ operation, ...args })).data as T
  return request<T>(url, options)
}

const json = (method: string, value: unknown): RequestInit => ({ method, body: JSON.stringify(value) })
export const ledger = {
  listTransactions: () => call<Transaction[]>('listTransactions', {}, '/api/transactions'),
  createTransaction: (value: TransactionInput) => call<Transaction>('createTransaction', { value }, '/api/transactions', json('POST', value)),
  updateTransaction: (id: number, value: TransactionInput) => call<Transaction>('updateTransaction', { id, value }, `/api/transactions/${id}`, json('PUT', value)),
  deleteTransaction: (id: number) => call<void>('deleteTransaction', { id }, `/api/transactions/${id}`, { method: 'DELETE' }),
  listCategories: () => call<Category[]>('listCategories', {}, '/api/categories'),
  createCategory: (kind: TransactionKind, name: string) => call<Category>('createCategory', { kind, name }, '/api/categories', json('POST', { kind, name })),
  renameCategory: (id: number, name: string) => call<Category>('renameCategory', { id, name }, `/api/categories/${id}`, json('PUT', { name })),
  deleteCategory: (id: number) => call<void>('deleteCategory', { id }, `/api/categories/${id}`, { method: 'DELETE' }),
  summary: (month: string, signal?: AbortSignal) => call<Summary>('summary', { month }, `/api/summary?month=${encodeURIComponent(month)}`, { signal }),
}
