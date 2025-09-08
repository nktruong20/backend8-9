const mongoose = require('mongoose');

module.exports = async function connectDB() {
  try {
    await mongoose.connect(process.env.DB_URL, { autoIndex: false, maxPoolSize: 10 });
    console.log('✅ MongoDB connected');
    console.log('DB_URL =', process.env.DB_URL);
    console.log('DB host/name =', mongoose.connection.host, mongoose.connection.name);
  } catch (err) {
    console.error('❌ MongoDB connection error:', err.message);
    process.exit(1);
  }
};

process.on('SIGINT', async () => {
  try {
    await mongoose.connection.close();
  } finally {
    process.exit(0);
  }
});
