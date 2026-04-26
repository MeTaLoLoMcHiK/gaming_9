import { Client } from 'pg';
import * as dotenv from 'dotenv';

dotenv.config(); // завантажує змінні з .env

const client = new Client({
  host: process.env.POSTGRES_HOST,
  port: Number(process.env.POSTGRES_PORT),
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
  database: process.env.POSTGRES_DB,
});

client.connect()
  .then(() => {
    console.log('✅ Connected to PostgreSQL!');
    return client.end();
  })
  .catch(err => {
    console.error('❌ Connection error', err);
  });