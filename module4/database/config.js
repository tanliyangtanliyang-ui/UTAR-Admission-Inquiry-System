const host = process.env.DB_HOST || '127.0.0.1';

export const databaseOptions = {
  host,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  // MySQL 8 requires an RSA key for full authentication over local TCP.
  allowPublicKeyRetrieval: ['127.0.0.1', 'localhost', '::1'].includes(host)
};