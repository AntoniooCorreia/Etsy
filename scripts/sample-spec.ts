import type { ProductSpec } from '../lib/spec'

/** Spec de exemplo, usada para testar o gerador sem gastar chamadas à API. */
export const sampleSpec: ProductSpec = {
  listing: {
    slug: 'paycheck-budget-debt-payoff',
    title: 'Paycheck Budget & Debt Payoff Tracker | Excel & Google Sheets Biweekly Budget Spreadsheet',
    subtitle: 'Plan every paycheck, track bills and watch your debt shrink',
    description:
      'Budget by paycheck instead of by month. Enter each paycheck, assign your bills and spending to it, and the dashboard shows what is left, how much went to debt and which categories are eating your money.\n\nWhat you get:\n- Paychecks sheet to log income\n- Expenses sheet with categories and the paycheck each bill belongs to\n- Debts sheet that calculates remaining balance and payoff progress\n- Dashboard with totals and spending by category\n\nWorks in Microsoft Excel (2019 or newer) and Google Sheets. Instant digital download, no physical item is shipped.',
    tags: ['paycheck budget', 'debt payoff', 'budget spreadsheet', 'biweekly budget', 'google sheets', 'excel template', 'bill tracker', 'expense tracker', 'money planner', 'debt snowball', 'finance tracker', 'budget template', 'savings tracker'],
    price_eur: 9,
    language: 'en',
  },
  workbook: {
    theme: { primary: '#2F5D50', accent: '#E9A23B' },
    currency: 'USD',
    sheets: [
      {
        name: 'Paychecks',
        purpose: 'Log every paycheck',
        columns: [
          { header: 'Pay date', type: 'date' },
          { header: 'Source', type: 'dropdown', options: ['Main job', 'Side hustle', 'Other'] },
          { header: 'Amount', type: 'currency' },
        ],
        computed: [],
        sample_rows: [
          ['2027-01-02', 'Main job', 1850],
          ['2027-01-16', 'Main job', 1850],
          ['2027-01-20', 'Side hustle', 320],
        ],
        totals: true,
      },
      {
        name: 'Expenses',
        purpose: 'Every bill and purchase, assigned to a paycheck',
        columns: [
          { header: 'Date', type: 'date' },
          { header: 'Description', type: 'text', width: 28 },
          { header: 'Category', type: 'dropdown', options: ['Housing', 'Food', 'Transport', 'Debt', 'Fun', 'Savings'] },
          { header: 'Amount', type: 'currency' },
          { header: 'Paid', type: 'checkbox' },
        ],
        computed: [],
        sample_rows: [
          ['2027-01-03', 'Rent', 'Housing', 1100, true],
          ['2027-01-05', 'Groceries', 'Food', 145.3, true],
          ['2027-01-08', 'Credit card payment', 'Debt', 250, true],
          ['2027-01-12', 'Gas', 'Transport', 52.1, false],
        ],
        totals: true,
      },
      {
        name: 'Debts',
        purpose: 'Debt balances and payoff progress',
        columns: [
          { header: 'Debt', type: 'text', width: 22 },
          { header: 'Starting balance', type: 'currency' },
          { header: 'Paid so far', type: 'currency' },
          { header: 'APR', type: 'percent' },
        ],
        computed: [
          { header: 'Remaining', type: 'currency', formula: '=[Starting balance]-[Paid so far]' },
          { header: 'Progress', type: 'percent', formula: '=IF([Starting balance]=0,0,[Paid so far]/[Starting balance])' },
        ],
        sample_rows: [
          ['Credit card', 3200, 900, 0.229],
          ['Car loan', 9800, 2100, 0.064],
          ['Student loan', 14500, 1200, 0.045],
        ],
        totals: true,
      },
    ],
    dashboard: {
      title: 'Money Dashboard',
      metrics: [
        { label: 'Total income', agg: 'sum', sheet: 'Paychecks', column: 'Amount' },
        { label: 'Total spent', agg: 'sum', sheet: 'Expenses', column: 'Amount' },
        { label: 'Paid to debt', agg: 'sum', sheet: 'Expenses', column: 'Amount', filter: { column: 'Category', equals: 'Debt' } },
        { label: 'Debt remaining', agg: 'sum', sheet: 'Debts', column: 'Remaining' },
        { label: 'Number of expenses', agg: 'count', sheet: 'Expenses', column: 'Description' },
      ],
      breakdowns: [
        { title: 'Spending by category', sheet: 'Expenses', group_by: 'Category', value_column: 'Amount', agg: 'sum' },
      ],
    },
    instructions: [
      'Log each paycheck in the Paychecks sheet.',
      'Add every bill and purchase in Expenses and pick a category.',
      'List your debts once and update "Paid so far" whenever you make a payment.',
      'Open the Dashboard to see income, spending and debt progress.',
      'Delete the example rows when you are ready to use it.',
    ],
  },
}
