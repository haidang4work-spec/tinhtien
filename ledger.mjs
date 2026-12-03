const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const categories = ['Ăn uống', 'Di chuyển', 'Lưu trú', 'Vui chơi', 'Khác'];
const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'"
};

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function response(body, type, status = 200) {
  return new Response(body, { status, headers: { ...headers, 'Content-Type': type + '; charset=utf-8' } });
}

function json(body, status) {
  return response(JSON.stringify(body), 'application/json', status);
}

function label(value, limit) {
  const clean = typeof value === 'string' ? value.trim().normalize('NFC') : '';
  if (!clean || clean.length > limit || /[\x00-\x1f\x7f]/.test(clean)) {
    throw new ApiError(400, 'Vui lòng nhập tên hợp lệ.');
  }
  return clean;
}

async function readBody(request) {
  const reader = request.body?.getReader();
  let size = 0;
  const decoder = new TextDecoder();
  let raw = '';
  try {
    if (!reader) throw new Error();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16000) {
        await reader.cancel();
        throw new ApiError(413, 'Dữ liệu gửi lên quá lớn.');
      }
      raw += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(raw + decoder.decode());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, 'Dữ liệu gửi lên chưa hợp lệ.');
  }
}

async function hash(token) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
    byte => byte.toString(16).padStart(2, '0')).join('');
}

function validateExpense(body, people) {
  const ids = new Set(people.map(person => person.id));
  const { amount, category, payer, split, date } = body;
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000000) {
    throw new ApiError(400, 'Nhập số tiền từ 1 đến 100.000.000.000 ₫.');
  }
  if (!ids.has(payer) || !Array.isArray(split) || !split.length || split.length > ids.size ||
      new Set(split).size !== split.length || split.some(id => !ids.has(id))) {
    throw new ApiError(400, 'Chọn người trả và ít nhất một người cùng chia.');
  }
  if (typeof date !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(date) ||
      new Date(date + 'T00:00:00Z').toJSON()?.slice(0, 10) !== date) {
    throw new ApiError(400, 'Chọn ngày chi hợp lệ.');
  }
  if (!categories.includes(category)) throw new ApiError(400, 'Chọn loại chi tiêu hợp lệ.');
  return { title: label(body.title, 100), amount, category, payer, split, date };
}

function mutate(state, action, body) {
  const { id } = body;
  if (typeof id !== 'string' || !idPattern.test(id)) throw new ApiError(400, 'Mã bản ghi chưa hợp lệ.');
  if (action === 'member') {
    if (state.people.some(person => person.id === id)) return false;
    if (state.people.length >= 150) throw new ApiError(409, 'Chuyến đi đã đủ 150 thành viên.');
    const name = label(body.name, 48);
    if (state.people.some(person => person.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'))) {
      throw new ApiError(409, 'Tên này đã có. Hãy dùng thêm biệt danh để phân biệt.');
    }
    state.people.push({ id, name });
    return true;
  }
  const index = state.expenses.findIndex(expense => expense.id === id);
  const current = state.expenses[index];
  if (action === 'add') {
    if (current) return false;
    if (state.expenses.length >= 1000) throw new ApiError(409, 'Sổ đã đủ 1.000 khoản chi.');
    state.expenses.push({ ...validateExpense(body, state.people), id, version: 1 });
    return true;
  }
  if (action === 'remove' && !current) return false;
  if (!current || current.version !== body.version) {
    throw new ApiError(409, 'Khoản chi vừa được thay đổi. Đóng cửa sổ và mở lại khoản chi để xem bản mới nhất.');
  }
  if (action === 'remove') state.expenses.splice(index, 1);
  else state.expenses[index] = { ...validateExpense(body, state.people), id, version: current.version + 1 };
  return true;
}

async function handleApi(request, query) {
  const url = new URL(request.url);
  const action = url.searchParams.get('action');
  const isRead = action === 'trip' && request.method === 'GET';
  const isWrite = ['create', 'member', 'add', 'edit', 'remove'].includes(action) && request.method === 'POST';
  if (!isRead && !isWrite) throw new ApiError(404, 'Không tìm thấy thao tác này.');
  if (request.method === 'POST' && request.headers.get('Origin') !== url.origin) {
    throw new ApiError(403, 'Hãy thao tác từ trang Đi Chung.');
  }
  const execute = async (statement, params) => {
    const result = await query(statement, params);
    if (!result) throw new ApiError(503, 'Cơ sở dữ liệu chưa được kết nối. Vui lòng báo người quản lý app.');
    return result;
  };
  const readTrip = async key => {
    const [row] = await execute('SELECT data, revision FROM trips WHERE access_hash = $1', [key]);
    return row;
  };
  if (action === 'create') {
    const body = await readBody(request);
    const state = { name: label(body.name, 70), people: [{ id: crypto.randomUUID(), name: label(body.person, 48) }], expenses: [] };
    if (typeof body.token !== 'string' || !/^[a-f0-9]{64}$/.test(body.token)) {
      throw new ApiError(400, 'Mã chuyến đi chưa hợp lệ.');
    }
    const key = await hash(body.token);
    const [inserted] = await execute(
      'INSERT INTO trips (access_hash, data) VALUES ($1, $2) ON CONFLICT (access_hash) DO NOTHING RETURNING revision',
      [key, JSON.stringify(state)]
    );
    if (inserted) return json({ ...state, revision: inserted.revision }, 201);
    const row = await readTrip(key);
    return json({ ...JSON.parse(row.data), revision: row.revision }, 201);
  }

  const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) throw new ApiError(404, 'Link chuyến đi không hợp lệ.');
  const key = await hash(token);
  const body = isWrite ? await readBody(request) : null;

  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await readTrip(key);
    if (!row) throw new ApiError(404, 'Không tìm thấy chuyến đi. Kiểm tra lại link được chia sẻ.');
    const state = JSON.parse(row.data);
    if (!body || !mutate(state, action, body)) return json({ ...state, revision: row.revision });
    const data = JSON.stringify(state);
    if (new TextEncoder().encode(data).length > 950000) {
      throw new ApiError(409, 'Sổ chi tiêu đã đầy.');
    }
    const [updated] = await execute(
      'UPDATE trips SET data = $1, revision = revision + 1 WHERE access_hash = $2 AND revision = $3 RETURNING revision',
      [data, key, row.revision]
    );
    if (updated) return json({ ...state, revision: updated.revision });
  }
  throw new ApiError(409, 'Nhóm đang cập nhật cùng lúc. Vui lòng lưu lại.');
}

export async function respondToLedger(request, query) {
  try {
    return await handleApi(request, query);
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error('Ledger request failed.', error.code ?? error.name);
    return json({ error: 'Chưa kết nối được với sổ chi tiêu. Vui lòng thử lại.' }, 500);
  }
}
