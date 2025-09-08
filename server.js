'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const http = require('http');
const { Server } = require('socket.io');
const cron = require('node-cron');
const mongoose = require('mongoose');
const dns = require('dns');

// Ưu tiên IPv4 (tránh lỗi 1 số VPS)
try { dns.setDefaultResultOrder?.('ipv4first'); } catch {}

const connectDB = require('./utils/db'); // KHÔNG destructure
connectDB();
process.on('SIGINT', async () => {
  try { await mongoose.connection.close(); } finally { process.exit(0); }
});

// Import middleware 
const authMiddleware = require('./middleware/auth');

// Import các route (đã tách)
const authRoutes = require('./routes/authRoutes');
const chatRoutes = require('./routes/chatRoutes');
const newsRoutes = require('./routes/newsRoutes');
const stockInfoRoutes = require('./routes/stockInfoRoutes');
const stocksRoutes = require('./routes/stocksRoutes');
const watchlistRoutes = require('./routes/watchlistRoutes');

// Import các controller phụ trợ cho socket/cron nếu cần
const { updateWatchlist } = require('./controllers/watchlistController');
const jwt = require('jsonwebtoken');

// Khởi tạo App, Server, Socket
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*', credentials: true } });

// Middlewares toàn cục
app.use(helmet());
const allowedOrigins = (process.env.CORS_ORIGINS || '*').split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
  credentials: true
}));
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false
}));
app.use(morgan('dev'));
app.use(express.json({ limit: '1mb' }));

// ========================
// Mount các route (REST API)
// ========================

// Auth (public)
app.use('/api/auth', authRoutes);

// Các nhóm còn lại đều cần token
app.use('/api/chat', authMiddleware, chatRoutes);
app.use('/api/news', authMiddleware, newsRoutes);
app.use('/api/stock-info', authMiddleware, stockInfoRoutes);
app.use('/api/stocks', authMiddleware, stocksRoutes);
app.use('/api/watchlist', authMiddleware, watchlistRoutes);

// Static & Health check
app.use(express.static('public'));
app.get('/', (_req, res) => res.json({ message: 'API is running 🚀' }));

// Debug chat (tuỳ chọn, xóa nếu không dùng)
const ChatMessage = require('./models/ChatMessage');
app.get('/api/chat/_debug', authMiddleware, async (req, res) => {
  try {
    const last = await ChatMessage.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(10);
    res.json({
      db: {
        url: process.env.DB_URL,
        host: mongoose.connection.host,
        name: mongoose.connection.name,
      },
      count: last.length,
      last,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ========================
// Socket.IO + Watchlist update + cron
// ========================
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.split(' ')[1];
    if (!token) return next(new Error('No token'));
    const user = jwt.verify(token, process.env.JWT_SECRET);
    socket.user = user;
    next();
  } catch (e) {
    next(e);
  }
});
io.on('connection', (socket) => {
  try {
    if (socket.user?.id) socket.join(socket.user.id.toString());
    console.log('Client connected:', socket.id, 'user:', socket.user?.id);
  } catch {}
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

// Lên lịch cập nhật watchlist mỗi 5 phút
cron.schedule('*/5 * * * *', () => {
  console.log('Bắt đầu cập nhật watchlist...');
  updateWatchlist(io); // Nếu function không nhận io thì chỉ gọi updateWatchlist()
});

// ========================
// Start server
// ========================
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
