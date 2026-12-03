export function settlement(people, expenses) {
  const accounts = new Map(people.map(person => [person.id, { ...person, paid: 0, owed: 0 }]));
  for (const expense of expenses) {
    accounts.get(expense.payer).paid += expense.amount;
    const base = Math.floor(expense.amount / expense.split.length);
    const remainder = expense.amount % expense.split.length;
    expense.split.forEach((id, index) => {
      accounts.get(id).owed += base + (index < remainder ? 1 : 0);
    });
  }
  const balances = [...accounts.values()].map(person => ({ ...person, balance: person.paid - person.owed }));
  const debts = balances.filter(person => person.balance < 0)
    .map(person => ({ id: person.id, amount: -person.balance })).sort((a, b) => b.amount - a.amount);
  const credits = balances.filter(person => person.balance > 0)
    .map(person => ({ id: person.id, amount: person.balance })).sort((a, b) => b.amount - a.amount);
  const transfers = [];
  let debtor = 0;
  let creditor = 0;
  while (debtor < debts.length && creditor < credits.length) {
    const from = debts[debtor];
    const to = credits[creditor];
    const amount = Math.min(from.amount, to.amount);
    transfers.push({ from: from.id, to: to.id, amount });
    from.amount -= amount;
    to.amount -= amount;
    if (!from.amount) debtor++;
    if (!to.amount) creditor++;
  }
  return { balances, transfers };
}
