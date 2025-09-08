const ChatMessage = require('../models/ChatMessage');
const OpenAI = require('openai');
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Import helpers & stock info controller:
const { getToday, getYesterday, getRange, getByDate } = require('./stockInfoController');

const SYSTEM_PROMPT = `Bạn là trợ lý tài chính tiếng Việt cho thị trường chứng khoán Việt Nam.
Múi giờ: Asia/Bangkok.
Nhiệm vụ: hiểu câu hỏi tự nhiên như "FPT hôm nay", "VNM hôm qua", "FPT 7 ngày", "FPT ngày 2025-08-15".
- Luôn normalize mã về UPPERCASE.
- Khi có thể, GỌI ĐÚNG TOOL với tham số JSON (symbol, date, days).
- Trả lời ngắn gọn, liệt kê số chính: đóng cửa, +/- %, cao/thấp, khối lượng nếu có.
- Nếu thiếu symbol hoặc ngày, hãy hỏi lại NGẮN GỌN.
- Luôn kết thúc bằng JSON tóm tắt (một dòng) dạng: {"symbol":"FPT","date":"YYYY-MM-DD","close":...,"pct":...,"high":...,"low":...,"volume":...}`;

const aiTools = [
  {
    type: 'function',
    function: {
      name: 'getToday',
      description: 'Lấy thông tin cổ phiếu trong NGÀY HÔM NAY (múi giờ VN).',
      parameters: { type: 'object', properties: { symbol: { type: 'string', description: 'Ví dụ: FPT, VNM' } }, required: ['symbol'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getYesterday',
      description: 'Lấy thông tin cổ phiếu NGÀY HÔM QUA (tự lùi đến phiên gần nhất nếu nghỉ).',
      parameters: { type: 'object', properties: { symbol: { type: 'string' } }, required: ['symbol'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getByDate',
      description: 'Lấy thông tin cổ phiếu theo ngày cụ thể (YYYY-MM-DD).',
      parameters: {
        type: 'object',
        properties: { symbol: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD' } },
        required: ['symbol', 'date']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getRange',
      description: 'Lấy lịch sử giá trong N ngày gần đây.',
      parameters: {
        type: 'object',
        properties: { symbol: { type: 'string' }, days: { type: 'integer', description: 'Ví dụ 7 hoặc 30' } },
        required: ['symbol', 'days']
      }
    }
  }
];

// Helper: Parse nhanh intent VN
function preparseVN(q) {
  const text = q.trim();
  const up = text.toUpperCase();
  const m = up.match(/\b([A-Z]{3,4})\b/); // FPT, VNM, HPG...
  const symbol = m ? m[1] : null;

  let intent = null;
  if (/HÔM\s*NAY/i.test(text)) intent = { name: 'getToday', args: { symbol } };
  else if (/HÔM\s*QUA/i.test(text)) intent = { name: 'getYesterday', args: { symbol } };
  else if (/\b(\d+)\s*(NGÀY|DAY|D)\b/i.test(text)) {
    const days = Number(text.match(/\b(\d+)\s*(NGÀY|DAY|D)\b/i)[1]);
    intent = { name: 'getRange', args: { symbol, days } };
  } else if (/\d{4}-\d{2}-\d{2}/.test(text)) {
    const date = text.match(/\d{4}-\d{2}-\d{2}/)[0];
    intent = { name: 'getByDate', args: { symbol, date } };
  }
  return symbol && intent ? intent : null;
}

// Map toolName → controller function
const toolMap = {
  getToday,
  getYesterday,
  getByDate,
  getRange
};

function buildStockReportPrompt({ code, today, avgVolume10d, RSI }) {
  return `
Dưới đây là dữ liệu cổ phiếu ${code} hôm nay:

- Giá tham chiếu: ${today.referencePrice}
- Giá mở cửa: ${today.open}
- Cao nhất: ${today.high}
- Thấp nhất: ${today.low}
- Giá đóng cửa: ${today.close} (${today.change} | ${today.percentChange}%)
- Biên độ dao động: ${today.low} – ${today.high}
- Khối lượng: ${today.volume}
- Khối lượng trung bình 10 phiên: ${avgVolume10d?.toFixed(0)}
- RSI(14): ${RSI || "N/A"}

Hãy viết báo cáo chi tiết bằng tiếng Việt theo cấu trúc:
1. Giá giao dịch.
2. Thanh khoản & khối lượng so với trung bình.
3. Biến động so với tham chiếu.
4. Phân tích kỹ thuật (RSI, tín hiệu mua/bán).
5. Dự báo/khuyến nghị (3–5 câu).
`;
}

// ===================
// CHAT CONTROLLER
// ===================
exports.query = async (req, res) => {
  try {
    const userQuery = (req.body?.query || req.body?.text || '').trim();
    if (!userQuery) return res.status(400).json({ success: false, message: 'Thiếu query' });

    // PATCH: báo cáo chi tiết
    const baoCaoChiTietMatch = userQuery.match(/báo\s*cáo\s*chi\s*tiết.*\b([A-Z]{2,5})\b.*hôm\s*nay/i);
    if (baoCaoChiTietMatch) {
      const code = baoCaoChiTietMatch[1].toUpperCase();

      // 1. Lấy dữ liệu giá hôm nay
      const fakeReqToday = { body: { symbol: code }, headers: req.headers, user: req.user };
      const fakeResToday = {
        _payload: null,
        status(c) { this._status = c; return this; },
        json(o) { this._payload = o; }
      };
      await getToday(fakeReqToday, fakeResToday);
      const today = fakeResToday._payload?.data;
      if (!today) return res.json({ success: false, message: `Không có dữ liệu hôm nay cho ${code}` });

      // 2. Lấy lịch sử 10 phiên gần nhất
      const fakeReqRange = { body: { symbol: code, days: 10 }, headers: req.headers, user: req.user };
      const fakeResRange = {
        _payload: null,
        status(c) { this._status = c; return this; },
        json(o) { this._payload = o; }
      };
      await getRange(fakeReqRange, fakeResRange);
      const rows = fakeResRange._payload?.data || [];
      const avgVolume10d =
        rows.length > 0
          ? rows.reduce((sum, r) => sum + (Number(r.volume) || 0), 0) / rows.length
          : 0;

      // 3. Tính RSI(14)
      function calcRSI(data, period = 14) {
        if (data.length < period + 1) return null;
        let gains = 0, losses = 0;
        for (let i = 1; i <= period; ++i) {
          const change = (data[i].close || 0) - (data[i - 1].close || 0);
          if (change > 0) gains += change;
          else losses -= change;
        }
        if (gains + losses === 0) return null;
        const rs = gains / (losses || 1);
        return (100 - 100 / (1 + rs)).toFixed(2);
      }
      const RSI = calcRSI(rows.slice(-15));

      // 4. Build prompt & call OpenAI
      const prompt = buildStockReportPrompt({ code, today, avgVolume10d, RSI });

      const gptRes = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: 'Bạn là chuyên gia chứng khoán Việt Nam.' },
          { role: 'user', content: prompt }
        ],
        max_tokens: 600,
        temperature: 0.55,
      });

      const answer = gptRes.choices?.[0]?.message?.content?.trim();

      const conversationId = req.body.conversationId || 'default';
      await ChatMessage.create({ userId: req.user.id, conversationId, from: 'user', text: userQuery });
      await ChatMessage.create({ userId: req.user.id, conversationId, from: 'bot', text: answer });

      return res.json({ success: true, answer, prompt });
    }
    // END PATCH: báo cáo chi tiết

    // Fallback: intent tool nhanh
    const fallback = preparseVN(userQuery);
    if (fallback && fallback.args.symbol) {
      const fakeReq = { body: fallback.args, headers: req.headers, user: req.user };
      const fakeRes = {
        _payload: null,
        status(c) { this._status = c; return this; },
        json(o) { this._payload = o; }
      };
      await toolMap[fallback.name](fakeReq, fakeRes);
      const payload = fakeRes._payload || { success: false };
      const conversationId = req.body.conversationId || 'default';
      await ChatMessage.create({ userId: req.user.id, conversationId, from: 'user', text: userQuery });
      await ChatMessage.create({ userId: req.user.id, conversationId, from: 'bot', text: JSON.stringify(payload) });

      return res.json(payload);
    }

    // AI chọn tool (OpenAI function calling)
    const first = await openai.responses.create({
      model: 'gpt-4o-mini',
      input: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userQuery }
      ],
      tools: aiTools
    });

    const segments = Array.isArray(first.output) ? first.output : [];
    const toolCalls = segments.filter((seg) => seg.type === 'tool_call' && seg.tool_call).map((seg) => seg.tool_call);

    // Không gọi tool → trả text luôn
    if (!toolCalls.length) {
      const conversationId = req.body.conversationId || 'default';
      await ChatMessage.create({ userId: req.user.id, conversationId, from: 'user', text: userQuery });
      await ChatMessage.create({ userId: req.user.id, conversationId, from: 'bot', text: first.output_text });

      return res.json({ success: true, answer: first.output_text });
    }

    // Thực thi tool và gom output
    const toolOutputs = [];
    for (const call of toolCalls) {
      const { name, arguments: args, id } = call;
      const handler = toolMap[name];
      if (!handler) continue;
      const fakeReq = { body: args, headers: req.headers, user: req.user };
      const fakeRes = {
        _payload: null,
        status(code) { this._status = code; return this; },
        json(obj) { this._payload = obj; }
      };
      await handler(fakeReq, fakeRes);
      const result = fakeRes._payload || { success: false, message: 'No payload' };
      toolOutputs.push({ tool_call_id: id, output: JSON.stringify(result) });
    }

    // Model đọc lại tool_outputs
    const second = await openai.responses.create({
      model: 'gpt-4o-mini',
      input: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userQuery }
      ],
      tools: aiTools,
      tool_outputs: toolOutputs
    });

    const answer = second.output_text;

    const conversationId = req.body.conversationId || 'default';
    await ChatMessage.create({ userId: req.user.id, conversationId, from: 'user', text: userQuery });
    await ChatMessage.create({ userId: req.user.id, conversationId, from: 'bot', text: answer });

    const debug = req.query.debug === '1';
    return res.json(
      debug
        ? { success: true, answer, tool_outputs: toolOutputs, openai_ids: { first: first.id, second: second.id } }
        : { success: true, answer }
    );
  } catch (err) {
    console.error('AI chat error:', err.message);
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.history = async (req, res) => {
  try {
    const messages = await ChatMessage.find({ userId: req.user.id }).sort({ createdAt: 1 });
    // Group theo conversationId
    const grouped = {};
    for (const m of messages) {
      const cid = m.conversationId || 'default';
      if (!grouped[cid]) grouped[cid] = [];
      grouped[cid].push(m);
    }
    // Dạng [{ conversationId, messages, title }]
    const conversations = Object.entries(grouped).map(([cid, msgs]) => ({
      conversationId: cid,
      messages: msgs,
      title: msgs[0]?.text?.slice(0, 40) || 'Đoạn chat'
    }));
    res.json({ success: true, conversations });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
