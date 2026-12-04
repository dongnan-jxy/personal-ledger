import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Capacitor } from '@capacitor/core'
import { ledger } from './ledger'
import type { Category, Summary, Transaction, TransactionKind } from './ledger'

const maxAmountCents = 9007199254740991n

function normalizeAmount(value: string): string | null {
  const match = /^(?:([0-9]+)(?:\.([0-9]{1,2}))?|\.([0-9]{1,2}))$/.exec(value.trim())
  if (!match) return null
  const whole = (match[1] || '0').replace(/^0+(?=\d)/, '')
  const fraction = (match[2] || match[3] || '').padEnd(2, '0')
  const cents = BigInt(whole) * 100n + BigInt(fraction)
  if (cents <= 0n || cents > maxAmountCents) return null
  return `${whole}.${fraction}`
}

const today = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

const money = (cents: number) =>
  `¥${new Intl.NumberFormat('zh-CN').format(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`

const summaryMoney = (value: string) => {
  const cents = BigInt(value)
  const absolute = cents < 0n ? -cents : cents
  return `${cents < 0n ? '−' : ''}¥${new Intl.NumberFormat('zh-CN').format(absolute / 100n)}.${String(absolute % 100n).padStart(2, '0')}`
}
const chartColors = ['#39765e', '#e59a78', '#e7bd68', '#728dac', '#a488a5', '#84ada5', '#ce8190', '#a6ae80']

function chartColor(index: number, count: number): string {
  return count <= chartColors.length ? chartColors[index] : `hsl(${Math.round(index * 360 / count)} 58% 43%)`
}

function formatPercentage(amount: bigint, total: bigint): string {
  if (amount > 0n && amount * 10000n < total) return '<0.01%'
  const hundredths = (amount * 10000n + total / 2n) / total
  return `${hundredths / 100n}.${String(hundredths % 100n).padStart(2, '0')}%`
}

function SummaryDetails({ summary, period }: { summary: Summary; period: '月' | '年' }) {
  const [selected, setSelected] = useState<string | null>(null)
  const total = BigInt(summary.expense_cents)
  const selectedItem = summary.categories.find((item) => item.category === selected)
  let cumulative = 0
  const segments = summary.categories.map((item, index) => {
    const start = cumulative
    cumulative += Number(BigInt(item.amount_cents) * 10000000000n / total) / 100000000
    const color = selectedItem && selectedItem.category !== item.category ? '#e8ece9' : chartColor(index, summary.categories.length)
    return `${color} ${start}% ${index === summary.categories.length - 1 ? 100 : cumulative}%`
  })
  return <>
    <div className="summary-totals"><div><span>收入</span><strong className="income-text">{summaryMoney(summary.income_cents)}</strong></div><div><span>支出</span><strong className="expense-text">{summaryMoney(summary.expense_cents)}</strong></div><div><span>结余</span><strong>{summaryMoney(summary.balance_cents)}</strong></div></div>
    <div className="category-section"><h3>支出分类</h3>{summary.categories.length === 0 ? <p className="summary-empty">本{period}暂无支出记录</p> : <div className="category-content">
      <div className="pie-group"><div className="pie-chart" role="img" aria-label={selectedItem ? `已选择${selectedItem.category}，${formatPercentage(BigInt(selectedItem.amount_cents), total)}` : `本${period}支出分类占比，详细金额和比例见分类列表`} style={{ background: `conic-gradient(${segments.join(', ')})` }} />{selectedItem && <p className="pie-selection" role="status">{selectedItem.category} · {formatPercentage(BigInt(selectedItem.amount_cents), total)}</p>}</div>
      <ul className="category-list">{summary.categories.map((item, index) => <li key={item.category}><button type="button" className="category-choice" aria-pressed={selectedItem?.category === item.category} onClick={() => setSelected(selectedItem?.category === item.category ? null : item.category)}><span className="category-name"><i style={{ background: chartColor(index, summary.categories.length) }} />{item.category}</span><span>{summaryMoney(item.amount_cents)}</span><span className="percentage">{formatPercentage(BigInt(item.amount_cents), total)}</span></button></li>)}</ul>
    </div>}</div>
  </>
}

function annualSummary(transactions: Transaction[], year: string): Summary {
  let income = 0n
  let expenses = 0n
  const totals = new Map<string, bigint>()
  for (const item of transactions) {
    if (!item.transaction_date.startsWith(`${year}-`)) continue
    const cents = BigInt(item.amount_cents)
    if (item.kind === 'income') income += cents
    else { expenses += cents; totals.set(item.category, (totals.get(item.category) || 0n) + cents) }
  }
  return {
    income_cents: String(income), expense_cents: String(expenses), balance_cents: String(income - expenses),
    categories: Array.from(totals, ([category, amount]) => ({ category, amount_cents: String(amount) }))
      .sort((a, b) => BigInt(a.amount_cents) === BigInt(b.amount_cents) ? a.category.localeCompare(b.category, 'zh-CN') : BigInt(a.amount_cents) > BigInt(b.amount_cents) ? -1 : 1),
  }
}

export default function App() {
  const [activePage, setActivePage] = useState<'record' | 'month' | 'year'>('record')
  const [year, setYear] = useState(() => today().slice(0, 4))
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [kind, setKind] = useState<TransactionKind>('expense')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [categories, setCategories] = useState<Category[]>([])
  const [categoryFilter, setCategoryFilter] = useState('')
  const [categoriesError, setCategoriesError] = useState(false)
  const [managingCategories, setManagingCategories] = useState(false)
  const [categoryName, setCategoryName] = useState('')
  const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null)
  const [categoryError, setCategoryError] = useState('')
  const [categorySaving, setCategorySaving] = useState(false)
  const [transactionDate, setTransactionDate] = useState(today())
  const [note, setNote] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loadError, setLoadError] = useState(false)
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [summary, setSummary] = useState<Summary | null>(null)
  const [summaryError, setSummaryError] = useState(false)
  const [summaryVersion, setSummaryVersion] = useState(0)
  const loadSequence = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    setSummary(null)
    setSummaryError(false)
    ledger.summary(month, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setSummary(result) })
      .catch(() => { if (!controller.signal.aborted) setSummaryError(true) })
    return () => controller.abort()
  }, [month, summaryVersion])

  async function loadTransactions() {
    const sequence = ++loadSequence.current
    setLoading(true)
    try {
      const items = await ledger.listTransactions()
      if (sequence !== loadSequence.current) return
      setTransactions(items)
      setLoadError(false)
      setSummaryVersion((version) => version + 1)
    } catch {
      if (sequence === loadSequence.current) setLoadError(true)
    } finally {
      if (sequence === loadSequence.current) setLoading(false)
    }
  }

  useEffect(() => {
    void loadTransactions()
    void loadCategories()
  }, [])

  async function loadCategories() {
    try {
      const items = await ledger.listCategories()
      setCategories(items)
      setCategoriesError(false)
    } catch {
      setCategoriesError(true)
    }
  }

  useEffect(() => {
    setCategory((current) => categories.some((item) => item.kind === kind && item.name === current)
      ? current : categories.find((item) => item.kind === kind)?.name || '')
  }, [categories, kind])

  async function saveCategory() {
    const name = categoryName.trim()
    if (!name) { setCategoryError('分类名称不能为空'); return }
    const oldCategory = categories.find((item) => item.id === editingCategoryId)
    if (editingCategoryId !== null && (!oldCategory || oldCategory.kind !== kind)) {
      setCategoryError('分类已变更，请重新选择要修改的分类')
      return
    }
    setCategorySaving(true)
    setCategoryError('')
    try {
      const saved = editingCategoryId === null
        ? await ledger.createCategory(kind, name)
        : await ledger.renameCategory(editingCategoryId, name)
      setCategories((items) => editingCategoryId === null ? [...items, saved] : items.map((item) => item.id === saved.id ? saved : item))
      if (oldCategory && categoryFilter === JSON.stringify([oldCategory.kind, oldCategory.name])) setCategoryFilter(JSON.stringify([saved.kind, saved.name]))
      if (editingCategoryId === null || (oldCategory?.kind === kind && oldCategory.name === category)) setCategory(saved.name)
      setCategoryName('')
      setEditingCategoryId(null)
      if (oldCategory) await loadTransactions()
    } catch (cause) {
      setCategoryError(cause instanceof Error ? cause.message : '保存分类失败')
    } finally {
      setCategorySaving(false)
    }
  }

  async function removeCategory(item: Category) {
    if (!window.confirm(`确定删除“${item.name}”分类吗？已有记录使用的分类无法删除。`)) return
    setCategorySaving(true)
    setCategoryError('')
    try {
      await ledger.deleteCategory(item.id)
      setCategories((items) => items.filter((categoryItem) => categoryItem.id !== item.id))
      if (categoryFilter === JSON.stringify([item.kind, item.name])) setCategoryFilter('')
      if (editingCategoryId === item.id) { setEditingCategoryId(null); setCategoryName('') }
    } catch (cause) {
      setCategoryError(cause instanceof Error ? cause.message : '删除分类失败')
    } finally {
      setCategorySaving(false)
    }
  }

  function changeKind(nextKind: TransactionKind) {
    if (nextKind === kind) return
    setKind(nextKind)
    setCategory(categories.find((item) => item.kind === nextKind)?.name || '')
    setEditingCategoryId(null)
    setCategoryName('')
    setCategoryError('')
  }

  function resetForm() {
    setKind('expense')
    setAmount('')
    setCategory(categories.find((item) => item.kind === 'expense')?.name || '')
    setTransactionDate(today())
    setNote('')
    setEditingId(null)
    setEditingCategoryId(null)
    setCategoryName('')
    setCategoryError('')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const normalizedAmount = normalizeAmount(amount)
    if (!normalizedAmount) {
      setNotice('')
      setError('请输入大于 0 且不超过 90,071,992,547,409.91 的金额，最多保留两位小数')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    const wasEditing = editingId !== null
    const payload = { kind, amount: normalizedAmount, category, transaction_date: transactionDate, note }
    try {
      if (editingId === null) {
        await ledger.createTransaction(payload)
      } else {
        await ledger.updateTransaction(editingId, payload)
      }
      resetForm()
      const savedMessage = wasEditing ? '记录已修改' : '记录已保存'
      setNotice(transactionDate.slice(0, 7) === month ? savedMessage : `${savedMessage}，请切换到 ${transactionDate.slice(0, 7)} 查看`)
      await loadTransactions()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  function beginEdit(transaction: Transaction) {
    setEditingCategoryId(null)
    setCategoryName('')
    setCategoryError('')
    setEditingId(transaction.id)
    setKind(transaction.kind)
    setAmount(`${Math.floor(transaction.amount_cents / 100)}.${String(transaction.amount_cents % 100).padStart(2, '0')}`)
    setCategory(transaction.category)
    setTransactionDate(transaction.transaction_date)
    setNote(transaction.note)
    setError('')
    setNotice('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function removeTransaction(transaction: Transaction) {
    if (!window.confirm(`确定删除这笔${transaction.kind === 'expense' ? '支出' : '收入'}记录吗？`)) return
    try {
      await ledger.deleteTransaction(transaction.id)
      if (editingId === transaction.id) resetForm()
      await loadTransactions()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除失败')
    }
  }

  const filterOptions = Array.from(new Map([...categories.map((item) => ({ kind: item.kind, category: item.name })), ...transactions].map((item) => {
    const value = JSON.stringify([item.kind, item.category])
    return [value, { value, kind: item.kind, name: item.category }] as const
  })).values())
  const monthTransactions = transactions.filter((item) => item.transaction_date.startsWith(`${month}-`))
  const filteredTransactions = categoryFilter
    ? monthTransactions.filter((item) => JSON.stringify([item.kind, item.category]) === categoryFilter)
    : monthTransactions
  const activeFilter = filterOptions.find((item) => item.value === categoryFilter)

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top"><span className="brand-mark">账</span> 小账本</a>
        <span className="local-badge"><i /> 本地个人账本</span>
      </header>

      <div className="content" id="top">
        <section className="page-heading">
          <div className="eyebrow">PERSONAL LEDGER</div>
          <h1>记好每一笔，心里更有数。</h1>
          <p>清楚记录日常收支，从每一笔开始了解自己的消费。</p>
        </section>

        {activePage === 'month' && <section className="panel summary-panel" aria-label="月度统计">
          <div className="panel-heading summary-heading"><div><span className="section-label">MONTHLY OVERVIEW</span><h2>月度收支</h2></div><label className="month-picker">统计月份 <input type="month" value={month} onChange={(event) => { if (event.target.value) setMonth(event.target.value) }} /></label></div>
          {summaryError ? <div className="summary-status" role="alert">无法读取月度统计，请检查{Capacitor.isNativePlatform() ? '本地数据' : '后端服务'}。 <button className="retry-button" onClick={() => setSummaryVersion((version) => version + 1)}>重试</button></div> : !summary ? <div className="summary-status">正在读取月度统计…</div> : <SummaryDetails summary={summary} period="月" />}
        </section>}

        {activePage === 'year' && <section className="panel summary-panel" aria-label="年度统计">
          <div className="panel-heading summary-heading"><h2>年度收支</h2><label className="month-picker">统计年份 <input type="number" inputMode="numeric" min="1" max="9999" value={year} onChange={(event) => { if (/^\d{0,4}$/.test(event.target.value)) setYear(event.target.value) }} /></label></div>
          {loading ? <div className="summary-status">正在读取年度统计…</div> : loadError ? <div className="summary-status" role="alert">无法读取年度统计，请检查{Capacitor.isNativePlatform() ? '本地数据' : '后端服务'}。 <button className="retry-button" onClick={() => void loadTransactions()}>重试</button></div> : !/^\d{4}$/.test(year) || year === '0000' ? <p className="summary-status">请输入有效的四位年份。</p> : <SummaryDetails summary={annualSummary(transactions, year)} period="年" />}
        </section>}

        {activePage === 'record' && <div className="workspace">
          <section className="panel form-panel">
            <div className="panel-heading">
              <div>
                <span className="section-label">TRANSACTION</span>
                <h2>{editingId === null ? '记一笔' : '修改记录'}</h2>
              </div>
              {editingId !== null && <button className="text-button" disabled={saving || categorySaving} onClick={resetForm}>取消修改</button>}
            </div>

            <div className="kind-switch" role="group" aria-label="收支类型">
              <button type="button" disabled={saving || categorySaving} aria-pressed={kind === 'expense'} className={kind === 'expense' ? 'active expense' : ''} onClick={() => changeKind('expense')}>支出</button>
              <button type="button" disabled={saving || categorySaving} aria-pressed={kind === 'income'} className={kind === 'income' ? 'active income' : ''} onClick={() => changeKind('income')}>收入</button>
            </div>

            <form onSubmit={handleSubmit}>
              <fieldset className="transaction-fields" disabled={saving || categorySaving}>
              <label className="field amount-field">
                <span>金额</span>
                <div className="amount-input"><span>¥</span><input required type="text" maxLength={20} inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
              </label>
              <div className="field-row">
                <div><label className="field category-field"><span>分类</span><select required value={category} onChange={(event) => setCategory(event.target.value)}><option value="" disabled>{categoriesError ? '分类加载失败' : '请选择分类'}</option>{categories.filter((item) => item.kind === kind).map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</select></label><button type="button" className="manage-toggle" onClick={() => setManagingCategories((open) => !open)} aria-expanded={managingCategories}>{managingCategories ? '收起分类管理' : '编辑分类'}</button></div>
                <label className="field"><span>日期</span><input required type="date" value={transactionDate} onChange={(event) => setTransactionDate(event.target.value)} /></label>
              </div>
            <div className="category-manager">
              {categoriesError && <div className="error-message" role="alert">分类读取失败。<button type="button" className="text-button" onClick={() => void loadCategories()}>重试</button></div>}
              {managingCategories && <div className="manage-content">
                <p>管理{kind === 'expense' ? '支出' : '收入'}分类；修改名称会同步更新已有记录，已使用的分类无法删除。</p>
                <ul className="manage-list">{categories.filter((item) => item.kind === kind).map((item) => <li key={item.id}><span>{item.name}</span><div className="manage-actions"><button type="button" disabled={categorySaving} onClick={() => { setEditingCategoryId(item.id); setCategoryName(item.name); setCategoryError('') }}>重命名</button><button type="button" className="delete-category" disabled={categorySaving} aria-label={`删除${item.name}分类`} onClick={() => void removeCategory(item)}>删除</button></div></li>)}</ul>
                <div className="category-form">
                  <label className="field"><span>{editingCategoryId === null ? '新增分类' : '修改分类名称'}</span><input maxLength={40} value={categoryName} onChange={(event) => setCategoryName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); if (!categorySaving) void saveCategory() } }} placeholder="输入分类名称" /></label>
                  {categoryError && <div className="error-message" role="alert">{categoryError}</div>}
                  <div className="category-actions"><button type="button" onClick={() => void saveCategory()} disabled={categorySaving}>{categorySaving ? '保存中…' : editingCategoryId === null ? '添加分类' : '保存名称'}</button>{editingCategoryId !== null && <button type="button" onClick={() => { setEditingCategoryId(null); setCategoryName(''); setCategoryError('') }}>取消</button>}</div>
                </div>
              </div>}
            </div>
              <label className="field"><span>备注 <small>选填</small></span><input maxLength={200} placeholder="例如：午餐、月薪" value={note} onChange={(event) => setNote(event.target.value)} /></label>
              {error && <div className="error-message" role="alert">{error}</div>}
              {notice && <div className="success-message" role="status">{notice}</div>}
              <button className="submit-button" disabled={saving} type="submit">{saving ? '正在保存…' : editingId === null ? '保存记录' : '保存修改'}</button>
              </fieldset>
            </form>
          </section>

          <section className="panel records-panel">
            <div className="panel-heading records-heading">
              <div><span className="section-label">YOUR RECORDS</span><h2>收支记录 {!loadError && <span className="count">{filteredTransactions.length}</span>}</h2></div>
              <button className="refresh-button" onClick={() => void loadTransactions()} aria-label="刷新记录">↻</button>
            </div>
            <label className="month-picker records-month">记录月份 <input type="month" value={month} onChange={(event) => { if (event.target.value) setMonth(event.target.value) }} /></label>
            <div className="records-filters">
              {(['expense', 'income'] as const).map((filterKind) => {
                const options = filterOptions.filter((item) => item.kind === filterKind)
                return <label className="records-filter" key={filterKind}>{filterKind === 'expense' ? '支出分类' : '收入分类'}<select value={options.some((item) => item.value === categoryFilter) ? categoryFilter : ''} onChange={(event) => setCategoryFilter(event.target.value)}><option value="">未选择</option>{options.map((item) => <option key={item.value} value={item.value}>{item.name}</option>)}</select></label>
              })}
              <button type="button" className="clear-filter" onClick={() => setCategoryFilter('')} disabled={!categoryFilter}>清除筛选</button>
            </div>
            <p className="filter-status" aria-live="polite">{activeFilter ? `${month} · ${activeFilter.kind === 'expense' ? '支出' : '收入'} · ${activeFilter.name}` : `当前显示 ${month} 的全部收支记录`}</p>
            {loading ? <div className="empty-state">正在读取记录…</div> : loadError ? (
              <div className="empty-state" role="alert"><strong>无法读取记账记录</strong><span>{Capacitor.isNativePlatform() ? '请检查本地数据后重试。' : '请检查后端服务是否运行，然后重试。'}</span><button className="retry-button" onClick={() => void loadTransactions()}>重试</button></div>
            ) : filteredTransactions.length === 0 ? (
              <div className="empty-state"><div className="empty-icon">＋</div><strong>{categoryFilter ? '本月该分类暂无记录' : '本月暂无记账记录'}</strong><span>{categoryFilter ? '可切换分类或清除筛选' : '可添加记录或切换月份查看'}</span></div>
            ) : (
              <div className="transaction-list">
                {filteredTransactions.map((transaction) => (
                  <article className="transaction-row" key={transaction.id}>
                    <div className={`transaction-icon ${transaction.kind}`}>{transaction.kind === 'expense' ? '−' : '+'}</div>
                    <div className="transaction-info"><strong>{transaction.category}</strong><span>{transaction.transaction_date}{transaction.note && ` · ${transaction.note}`}</span></div>
                    <div className={`transaction-amount ${transaction.kind}`}>{transaction.kind === 'expense' ? '−' : '+'}{money(transaction.amount_cents)}</div>
                    <div className="row-actions"><button disabled={saving || categorySaving} onClick={() => beginEdit(transaction)} aria-label="编辑记录">编辑</button><button disabled={saving || categorySaving} onClick={() => void removeTransaction(transaction)} aria-label="删除记录">删除</button></div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>}
        <footer>记录保存在本机运行的 SQLite 数据库中。</footer>
      </div>
      <nav className="bottom-nav" aria-label="页面导航">
        {([['record', '记账', '✎'], ['month', '月度统计', '◔'], ['year', '年度统计', '◴']] as const).map(([page, label, icon]) => <button key={page} type="button" className={activePage === page ? 'selected' : ''} aria-current={activePage === page ? 'page' : undefined} onClick={() => { setActivePage(page); window.scrollTo({ top: 0, behavior: 'auto' }) }}><span aria-hidden="true">{icon}</span>{label}</button>)}
      </nav>
    </main>
  )
}
