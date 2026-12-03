import { settlement } from '/settlement.js';

const $ = selector => document.querySelector(selector);
const money = amount => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const icon = path => '<svg viewBox="0 0 24 24" aria-hidden="true">' + path + '</svg>';
const plus = icon('<path d="M12 5v14M5 12h14"/>');
const edit = icon('<path d="m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20z"/>');
const cross = icon('<path d="m6 6 12 12M6 18 18 6"/>');
const categories = {
  'Ăn uống': icon('<path d="M4 3v5a3 3 0 0 0 6 0V3M7 3v18M19 3c-3 2-4 5-4 9h4m0-9v18"/>'),
  'Di chuyển': icon('<rect x="4" y="4" width="16" height="14" rx="4"/><path d="M4 10h16M7 18v3m10-3v3M7 14h1m8 0h1"/>'),
  'Lưu trú': icon('<path d="M3 19V6m18 13v-6a3 3 0 0 0-3-3H9v6m-6 0h18"/><circle cx="6" cy="11" r="1.5"/>'),
  'Vui chơi': icon('<path d="m12 3 2.7 5.7 6.3.9-4.5 4.5 1 6.3-5.5-3-5.5 3 1-6.3L3 9.6l6.3-.9L12 3z"/>'),
  'Khác': icon('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h8M8 17h4"/>')
};

let token = '';
let createToken = '';
let trip = null;
let currentTab = 'expenses';
let noticeTimer;
let loadGeneration = 0;
let syncing = false;
const dialog = $('#dialog');

async function api(path, data, key = token) {
  const headers = { Accept: 'application/json' };
  if (key) headers.Authorization = 'Bearer ' + key;
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  let result;
  try {
    result = await fetch('/api/ledger?action=' + encodeURIComponent(path), {
      method: data === undefined ? 'GET' : 'POST',
      headers,
      body: data === undefined ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    throw new Error('Mất kết nối. Kiểm tra mạng rồi thử lại.');
  }
  const response = await result.json().catch(() => null);
  if (!result.ok || !response) throw new Error(response?.error ?? 'Máy chủ chưa phản hồi. Vui lòng thử lại.');
  return response;
}

function show(id) {
  for (const screen of ['welcome', 'loading', 'load-error', 'dashboard']) {
    $('#' + screen).hidden = screen !== id;
  }
  $('#share').hidden = id !== 'dashboard';
}

function accept(next) {
  if (trip && next.revision <= trip.revision) return;
  trip = next;
  render();
}

async function openTrip() {
  const generation = ++loadGeneration;
  token = location.hash.slice(1);
  trip = null;
  currentTab = 'expenses';
  $('#sync-error').hidden = true;
  if (dialog.open) dialog.close();
  if (!token) {
    document.title = 'Đi Chung – Sổ chi tiêu chuyến đi';
    show('welcome');
    return;
  }
  show('loading');
  try {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Kiểm tra lại link được chia sẻ.');
    const next = await api('trip');
    if (generation !== loadGeneration) return;
    accept(next);
    show('dashboard');
  } catch (error) {
    if (generation !== loadGeneration) return;
    $('#load-message').textContent = error.message;
    show('load-error');
  }
}

async function refresh() {
  if (!trip || document.hidden || syncing) return;
  syncing = true;
  const generation = loadGeneration;
  try {
    const next = await api('trip');
    if (generation !== loadGeneration) return;
    accept(next);
    $('#sync-error').hidden = true;
  } catch {
    if (generation !== loadGeneration) return;
    $('#sync-error').textContent = 'Chưa nhận được cập nhật từ nhóm. Đang thử kết nối lại…';
    $('#sync-error').hidden = false;
  } finally {
    syncing = false;
  }
}

function toast(message) {
  const element = $('#toast');
  clearTimeout(noticeTimer);
  element.textContent = message;
  element.hidden = false;
  noticeTimer = setTimeout(() => { element.hidden = true; }, 2800);
}

function heading(title, action = '', button = '') {
  return '<div class="section-head"><h2>' + title + '</h2>' +
    (action ? '<button class="button primary" data-action="' + action + '">' + plus + button + '</button>' : '') +
    '</div>';
}

const empty = message => '<p class="empty">' + message + '</p>';
const list = rows => '<ul class="list">' + rows.join('') + '</ul>';
const avatar = person => '<span class="avatar" aria-hidden="true">' + escape(Array.from(person.name)[0].toLocaleUpperCase('vi')) + '</span>';

function render() {
  const { name, people, expenses } = trip;
  $('#trip-name').textContent = name;
  $('#trip-count').textContent = people.length + ' thành viên · ' + expenses.length + ' khoản chi';
  $('#trip-total').textContent = money(expenses.reduce((total, expense) => total + expense.amount, 0));
  document.title = name + ' – Đi Chung';
  for (const button of document.querySelectorAll('[data-tab]')) {
    if (button.dataset.tab === currentTab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }

  const names = new Map(people.map(person => [person.id, escape(person.name)]));
  let markup;
  if (currentTab === 'expenses') {
    const rows = [...expenses].reverse().sort((a, b) => b.date.localeCompare(a.date)).map(expense =>
      '<li class="row"><span class="category" title="' + expense.category + '">' + categories[expense.category] + '</span>' +
      '<div class="row-copy"><strong>' + escape(expense.title) + '</strong><small>' + names.get(expense.payer) +
      ' đã trả · ' + dateFormat.format(new Date(expense.date + 'T12:00:00Z')) + ' · Chia ' + expense.split.length + ' người</small></div>' +
      '<span class="sum">' + money(expense.amount) + '</span>' +
      '<button class="icon-button" data-expense="' + expense.id + '" aria-label="Sửa ' + escape(expense.title) + '">' + edit + '</button></li>'
    );
    markup = '<section class="panel">' + heading('Các khoản chi', 'expense', 'Thêm khoản chi') +
      (rows.length ? list(rows) : empty('Chưa có khoản chi. Thêm khoản đầu tiên khi có người ứng tiền.')) + '</section>';
  } else if (currentTab === 'people') {
    markup = '<section class="panel">' + heading('Thành viên', 'member', 'Thêm người') +
      list(people.map(person => '<li class="row">' + avatar(person) +
        '<div class="row-copy"><strong>' + escape(person.name) + '</strong></div></li>')) + '</section>';
  } else {
    const { balances, transfers } = settlement(people, expenses);
    markup = '<section class="panel">' + heading('Gợi ý chuyển tiền') +
      (transfers.length ? list(transfers.map(item =>
        '<li class="row transfer"><div class="row-copy"><strong>' + names.get(item.from) +
        ' chuyển cho ' + names.get(item.to) + '</strong></div><span class="sum">' + money(item.amount) + '</span></li>'
      )) : empty(expenses.length ? 'Mọi người đã cân bằng. Không có khoản cần chuyển.' : 'Sẽ có gợi ý chuyển tiền sau khi nhóm ghi chi tiêu.')) +
      '</section><section class="panel">' + heading('Số dư từng người') +
      list(balances.map(person => {
        const status = person.balance > 0 ? 'Nhận' : person.balance < 0 ? 'Trả' : '';
        const color = person.balance > 0 ? 'positive' : person.balance < 0 ? 'negative' : '';
        return '<li class="row">' + avatar(person) + '<div class="row-copy"><strong>' + escape(person.name) +
          '</strong><small>Đã ứng ' + money(person.paid) + ' · Phần chi ' + money(person.owed) +
          '</small></div><span class="sum ' + color + '">' + (status ? status + ' ' : '') + money(Math.abs(person.balance)) + '</span></li>';
      })) + '</section>';
  }
  $('#content').innerHTML = markup;
}

function formError(form, message = '') {
  const error = form.querySelector('.error');
  error.textContent = message;
  error.hidden = !message;
}

async function submit(form, work) {
  if (form.dataset.pending) return;
  form.dataset.pending = 'yes';
  const buttons = [...form.querySelectorAll('button')];
  for (const button of buttons) button.disabled = true;
  formError(form);
  try {
    await work();
  } catch (error) {
    formError(form, error.message);
  } finally {
    delete form.dataset.pending;
    for (const button of buttons) button.disabled = false;
  }
}

function modal(title, body) {
  $('#dialog-content').innerHTML = '<div class="dialog-head"><h2 id="dialog-title">' + title +
    '</h2><button class="icon-button" aria-label="Đóng" type="button" id="close-dialog">' + cross + '</button></div>' + body;
  $('#close-dialog').onclick = () => {
    if (!dialog.querySelector('form')?.dataset.pending) dialog.close();
  };
  dialog.showModal();
  return dialog.querySelector('form');
}

async function saveChange(path, payload, message) {
  const generation = loadGeneration;
  const next = await api(path, payload);
  if (generation !== loadGeneration) return;
  accept(next);
  dialog.close();
  toast(message);
}

function memberForm() {
  const id = crypto.randomUUID();
  const form = modal('Thêm thành viên', '<form><label>Tên hoặc biệt danh<input name="name" maxlength="48" required autofocus></label>' +
    '<p class="error" role="alert" hidden></p><div class="form-actions"><button class="button primary">Thêm thành viên</button></div></form>');
  form.onsubmit = event => {
    event.preventDefault();
    const name = new FormData(form).get('name');
    submit(form, () => saveChange('member', { name, id }, 'Đã thêm thành viên.'));
  };
}

function expenseForm(expense) {
  const id = expense?.id ?? crypto.randomUUID();
  const pick = (value, title, selected) => '<option value="' + escape(value) + '"' +
    (value === selected ? ' selected' : '') + '>' + escape(title) + '</option>';
  const people = trip.people;
  const options = people.map(person => pick(person.id, person.name, expense?.payer));
  const checks = people.map(person => '<label class="check"><input type="checkbox" name="split" value="' + person.id + '"' +
    (!expense || expense.split.includes(person.id) ? ' checked' : '') + '>' + escape(person.name) + '</label>');
  const form = modal(expense ? 'Sửa khoản chi' : 'Thêm khoản chi',
    '<form><label>Nội dung<input name="title" maxlength="100" value="' + escape(expense?.title ?? '') + '" placeholder="Ví dụ Tiền ăn tối" required autofocus></label>' +
    '<div class="field-pair"><label>Số tiền (₫)<input name="amount" inputmode="numeric" maxlength="17" value="' + (expense?.amount ?? '') + '" placeholder="600000" required></label>' +
    '<label>Ngày chi<input name="date" type="date" min="2000-01-01" max="2099-12-31" value="' + (expense?.date ?? today()) + '" required></label></div>' +
    '<div class="field-pair"><label>Người đã trả<select name="payer" required>' +
    (people.length > 1 ? pick('', 'Chọn người trả', expense?.payer ?? '') : '') + options.join('') + '</select></label><label>Loại chi tiêu<select name="category">' +
    Object.keys(categories).map(category => pick(category, category, expense?.category)).join('') + '</select></label></div>' +
    '<fieldset class="checks"><legend>Những người cùng chia đều</legend><div class="check-tools"><button class="label-button" data-check="all" type="button">Chọn tất cả</button>' +
    '<button class="label-button" data-check="none" type="button">Bỏ chọn hết</button></div><div class="check-grid">' + checks.join('') + '</div></fieldset>' +
    '<p class="error" role="alert" hidden></p><div class="form-actions">' +
    (expense ? '<button class="button danger" type="button" data-remove>Xóa khoản chi</button>' : '') +
    '<button class="button primary">Lưu khoản chi</button></div></form>');
  for (const button of form.querySelectorAll('[data-check]')) {
    button.onclick = () => {
      for (const checkbox of form.querySelectorAll('input[name=split]')) checkbox.checked = button.dataset.check === 'all';
    };
  }
  if (expense) form.querySelector('[data-remove]').onclick = () => {
    if (!confirm('Xóa khoản “' + expense.title + '” khỏi sổ chi tiêu?')) return;
    submit(form, () => saveChange('remove', { id, version: expense.version }, 'Đã xóa khoản chi.'));
  };
  form.onsubmit = event => {
    event.preventDefault();
    const payload = new FormData(form);
    const entered = String(payload.get('amount')).trim();
    const split = payload.getAll('split');
    if (!/^([0-9]+|[0-9]{1,3}(\.[0-9]{3})+|[0-9]{1,3}(\s[0-9]{3})+)$/.test(entered)) {
      return formError(form, 'Nhập số nguyên bằng đồng, ví dụ 600.000.');
    }
    if (!split.length) return formError(form, 'Chọn ít nhất một người cùng chia.');
    submit(form, () => saveChange(expense ? 'edit' : 'add', {
        id, version: expense?.version, title: payload.get('title'), amount: Number(entered.replace(/[.\s]/g, '')),
        date: payload.get('date'), category: payload.get('category'), payer: payload.get('payer'), split
    }, 'Đã lưu khoản chi.'));
  };
}

$('#create-form').onsubmit = event => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  submit(form, async () => {
    createToken ||= Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
    await api('create', { ...values, token: createToken }, '');
    history.pushState(null, '', '#' + createToken);
    createToken = '';
    form.reset();
    await openTrip();
  });
};
$('#retry').onclick = openTrip;
$('.tabs').onclick = event => {
  const button = event.target.closest('[data-tab]');
  if (button) {
    currentTab = button.dataset.tab;
    render();
  }
};
$('#content').onclick = event => {
  const button = event.target.closest('button');
  if (button?.dataset.action === 'member') memberForm();
  if (button?.dataset.action === 'expense') expenseForm();
  if (button?.dataset.expense) {
    const expense = trip.expenses.find(item => item.id === button.dataset.expense);
    if (expense) expenseForm(expense);
  }
};
$('#share').onclick = async () => {
  const link = location.origin + '/#' + token;
  try {
    await navigator.clipboard.writeText(link);
    toast('Đã sao chép. Ai có link đều có thể cập nhật sổ.');
  } catch {
    const form = modal('Link mời vào chuyến đi', '<form><label>Ai có link đều có thể xem và cập nhật<input name="link" readonly autofocus></label></form>');
    form.elements.link.value = link;
    form.elements.link.select();
    form.onsubmit = event => event.preventDefault();
  }
};
dialog.addEventListener('cancel', event => {
  if (dialog.querySelector('form')?.dataset.pending) event.preventDefault();
});
window.addEventListener('hashchange', openTrip);
window.addEventListener('focus', refresh);
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 5000);
openTrip();
