#!/usr/bin/env node

/**
 * Комплексна перевірка мікросервісної архітектури
 * Запуск: node check-all.js
 */

const http = require('http');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// ==================== КОНФІГУРАЦІЯ ====================
const CONFIG = {
  services: {
    'API Gateway':      { port: 3000, healthPath: '/health', expectedStatus: 200 },
    'Auth Service':     { port: 3001, healthPath: '/health', expectedStatus: 200 },
    'User Service':     { port: 3002, healthPath: '/health', expectedStatus: 200 },
    'Game Service':     { port: 3003, healthPath: '/health', expectedStatus: 200 },
    'Payment Service':  { port: 3004, healthPath: '/health', expectedStatus: 200 },
    'Notification':     { port: 3005, healthPath: '/health', expectedStatus: 200 },
  },
  databases: {
    postgres: { port: 5432, type: 'PostgreSQL' },
    // redis:  { port: 6379, type: 'Redis' },
  },
  messageBrokers: {
    rabbitmq: { port: 5672, type: 'RabbitMQ' },
    // kafka:  { port: 9092, type: 'Kafka' },
  },
  dockerComposeFile: 'docker-compose.yml',
  envFile: '.env',
};

// ==================== ДОПОМІЖНІ ФУНКЦІЇ ====================
function color(text, colorCode) {
  return `\x1b[${colorCode}m${text}\x1b[0m`;
}
function green(text)  { return color(text, 32); }
function red(text)    { return color(text, 31); }
function yellow(text) { return color(text, 33); }
function cyan(text)   { return color(text, 36); }
function white(text)  { return color(text, 37); }

function printHeader(title) {
  console.log('\n' + cyan('═══════════════════════════════════════════════════'));
  console.log(cyan(`   ${title}`));
  console.log(cyan('═══════════════════════════════════════════════════'));
}

function printSuccess(msg) { console.log(green('  ✓ ' + msg)); }
function printError(msg)   { console.log(red('  ✗ ' + msg)); }
function printInfo(msg)    { console.log(cyan('  ℹ ' + msg)); }
function printWarn(msg)    { console.log(yellow('  ⚠ ' + msg)); }

function checkPort(port, timeout = 2000) {
  return new Promise((resolve) => {
    const socket = require('net').createConnection(port, 'localhost');
    socket.setTimeout(timeout);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function httpGet(url, timeout = 3000) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ ok: res.statusCode === 200, status: res.statusCode, data }));
    });
    req.on('error', () => resolve({ ok: false, error: true }));
    req.setTimeout(timeout, () => {
      req.destroy();
      resolve({ ok: false, timeout: true });
    });
  });
}

// ==================== ПЕРЕВІРКИ ====================
async function checkEnvironment() {
  printHeader('1. ОТОЧЕННЯ');
  
  const nodeVersion = process.version;
  printInfo(`Node.js версія: ${nodeVersion}`);
  if (parseInt(nodeVersion.slice(1)) < 14) printWarn('Рекомендується Node.js 14+');
  else printSuccess('Node.js версія OK');

  if (fs.existsSync('package.json')) {
    printSuccess('package.json знайдено');
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    if (pkg.scripts && pkg.scripts['start:dev']) printSuccess('NestJS скрипт start:dev знайдено');
  } else {
    printError('package.json не знайдено');
  }

  if (fs.existsSync(CONFIG.envFile)) {
    printSuccess('.env файл існує');
    const envContent = fs.readFileSync(CONFIG.envFile, 'utf8');
    const hasDb = envContent.match(/DB_(HOST|PORT|USERNAME|PASSWORD|DATABASE)/);
    if (hasDb) printSuccess('Змінні БД знайдено в .env');
    else printWarn('У .env відсутні змінні для БД');
  } else {
    printWarn('.env файл не знайдено (можливо використовуєте змінні середовища)');
  }
}

async function checkDocker() {
  printHeader('2. DOCKER');
  try {
    const dockerVersion = execSync('docker --version', { encoding: 'utf8', stdio: 'pipe' }).trim();
    printSuccess(`Docker встановлено: ${dockerVersion}`);
    
    try {
      execSync('docker ps', { stdio: 'pipe' });
      printSuccess('Docker демон запущено');
      
      try {
        execSync('docker compose version', { stdio: 'pipe' });
        printSuccess('Docker Compose (V2) доступний');
      } catch {
        try {
          execSync('docker-compose --version', { stdio: 'pipe' });
          printSuccess('Docker Compose (V1) доступний');
        } catch {
          printWarn('Docker Compose не знайдено (встановіть окремо)');
        }
      }
      
      if (fs.existsSync(CONFIG.dockerComposeFile)) {
        printInfo(`Знайдено ${CONFIG.dockerComposeFile}`);
        const psOutput = execSync('docker ps --format "{{.Names}}"', { encoding: 'utf8' });
        const containers = psOutput.split('\n').filter(c => c.includes('gaming') || c.includes('postgres') || c.includes('pgadmin'));
        if (containers.length > 0) {
          printSuccess(`Запущено контейнерів: ${containers.length}`);
          containers.forEach(c => printInfo(`  - ${c}`));
        } else {
          printWarn('Немає запущених контейнерів. Виконайте: docker compose up -d');
        }
      } else {
        printWarn(`Файл ${CONFIG.dockerComposeFile} не знайдено`);
      }
    } catch {
      printError('Docker демон не запущено! Запустіть Docker Desktop');
    }
  } catch (e) {
    printError('Docker не встановлено або не в PATH');
  }
}

async function checkServices() {
  printHeader('3. МІКРОСЕРВІСИ (HTTP)');
  let anyUp = false;
  for (const [name, cfg] of Object.entries(CONFIG.services)) {
    const portOpen = await checkPort(cfg.port);
    if (!portOpen) {
      printError(`${name} порт ${cfg.port} закрито`);
      continue;
    }
    
    const url = `http://localhost:${cfg.port}${cfg.healthPath}`;
    const result = await httpGet(url);
    if (result.ok) {
      printSuccess(`${name} → ${url} (${result.status})`);
      anyUp = true;
    } else if (result.timeout) {
      printError(`${name} → таймаут ${url}`);
    } else if (result.error) {
      printError(`${name} → помилка з'єднання ${url}`);
    } else {
      printWarn(`${name} → ${url} відповідь ${result.status} (очікувався 200)`);
    }
  }
  if (!anyUp) {
    printWarn('Жоден мікросервіс не відповідає. Запустіть сервіси: npm run start:dev або docker compose up');
  }
}

async function checkDatabases() {
  printHeader('4. БАЗИ ДАНИХ');
  for (const [name, cfg] of Object.entries(CONFIG.databases)) {
    const open = await checkPort(cfg.port);
    if (open) {
      printSuccess(`${cfg.type} порт ${cfg.port} відкрито`);
      if (name === 'postgres') {
        try {
          const container = execSync('docker ps --filter "name=postgres" --format "{{.Names}}"', { encoding: 'utf8' }).trim();
          if (container) {
            const dbList = execSync(`docker exec ${container} psql -U postgres -lqt`, { encoding: 'utf8', stdio: 'pipe' });
            const dbCount = dbList.split('\n').filter(l => l.trim()).length;
            printSuccess(`PostgreSQL через Docker: ${dbCount} баз даних`);
          } else {
            const pg = require('pg');
            const client = new pg.Client({ host: 'localhost', port: 5432, user: 'postgres', password: 'postgres', database: 'postgres' });
            await client.connect();
            const res = await client.query('SELECT 1 as test');
            await client.end();
            printSuccess('PostgreSQL доступний локально');
          }
        } catch (e) {
          printWarn(`PostgreSQL доступний, але підключитись не вдалось: ${e.message}`);
        }
      }
    } else {
      printError(`${cfg.type} порт ${cfg.port} закрито`);
    }
  }
}

async function checkMessageBrokers() {
  printHeader('5. ЧЕРГИ ПОВІДОМЛЕНЬ');
  for (const [name, cfg] of Object.entries(CONFIG.messageBrokers)) {
    const open = await checkPort(cfg.port);
    if (open) {
      printSuccess(`${cfg.type} порт ${cfg.port} відкрито`);
      if (name === 'rabbitmq') {
        try {
          const amqp = require('amqplib');
          const conn = await amqp.connect(`amqp://localhost:${cfg.port}`);
          await conn.close();
          printSuccess('RabbitMQ підключення успішне');
        } catch (e) {
          printWarn(`Порт відкрито, але AMQP підключення не вдалось: ${e.message}`);
        }
      }
    } else {
      printInfo(`${cfg.type} порт ${cfg.port} закрито (опціонально)`);
    }
  }
}

async function checkInterServiceCommunication() {
  printHeader('6. ВЗАЄМОДІЯ СЕРВІСІВ (наскрізний тест)');
  
  const authOpen = await checkPort(CONFIG.services['Auth Service'].port);
  if (!authOpen) {
    printWarn('Auth Service не запущено, пропускаємо наскрізний тест');
    return;
  }
  
  const testEmail = `test_${Date.now()}@example.com`;
  printInfo(`Спроба зареєструвати ${testEmail} через Auth Service...`);
  const registerResult = await httpPost('http://localhost:3001/auth/register', {
    email: testEmail,
    password: 'Test123456!'
  });
  
  if (!registerResult.ok) {
    printError(`Реєстрація не вдалась: ${registerResult.status || registerResult.error}`);
    printWarn('Можливо ендпоїнти /auth/register або /auth/login не реалізовано');
    return;
  }
  
  printSuccess('Реєстрація пройшла успішно');
  const token = registerResult.data?.access_token;
  if (!token) {
    printWarn('Токен не отримано, подальші тести неможливі');
    return;
  }
  
  const userServicePort = CONFIG.services['User Service'].port;
  if (await checkPort(userServicePort)) {
    const userProfile = await httpGet('http://localhost:3002/users/profile', token);
    if (userProfile.ok) printSuccess('User Service: профіль отримано');
    else printWarn('User Service: не вдалося отримати профіль');
  }
  
  const gamePort = CONFIG.services['Game Service'].port;
  if (await checkPort(gamePort)) {
    const createGame = await httpPost('http://localhost:3003/games', { type: 'chess' }, token);
    if (createGame.ok) printSuccess('Game Service: гру створено');
    else printWarn('Game Service: створення гри не вдалось');
  }
  
  printInfo('Наскрізний тест завершено');
}

// Допоміжна функція HTTP POST
function httpPost(url, body, token = null) {
  return new Promise((resolve) => {
    const parsedUrl = new URL(url);
    const options = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port,
      path: parsedUrl.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      }
    };
    if (token) options.headers['Authorization'] = `Bearer ${token}`;
    
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          resolve({ ok: res.statusCode === 200 || res.statusCode === 201, status: res.statusCode, data: json });
        } catch {
          resolve({ ok: false, status: res.statusCode, data: null });
        }
      });
    });
    req.on('error', (err) => resolve({ ok: false, error: err.message }));
    req.setTimeout(3000, () => {
      req.destroy();
      resolve({ ok: false, timeout: true });
    });
    req.write(JSON.stringify(body));
    req.end();
  });
}

// Перевизначення httpGet для підтримки токена
const originalHttpGet = httpGet;
httpGet = function(url, token = null) {
  return new Promise((resolve) => {
    const parsedUrl = new URL(url);
    const options = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port,
      path: parsedUrl.pathname,
      headers: {}
    };
    if (token) options.headers['Authorization'] = `Bearer ${token}`;
    
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ ok: res.statusCode === 200, status: res.statusCode, data }));
    });
    req.on('error', () => resolve({ ok: false, error: true }));
    req.setTimeout(3000, () => {
      req.destroy();
      resolve({ ok: false, timeout: true });
    });
    req.end();
  });
};

// ==================== ГОЛОВНА ФУНКЦІЯ ====================
async function main() {
  console.clear();
  console.log(cyan('\n╔═══════════════════════════════════════════════════╗'));
  console.log(cyan('║       МІКРОСЕРВІСИ - ПОВНА ПЕРЕВІРКА         ║'));
  console.log(cyan('╚═══════════════════════════════════════════════════╝'));
  
  await checkEnvironment();
  await checkDocker();
  await checkServices();
  await checkDatabases();
  await checkMessageBrokers();
  await checkInterServiceCommunication();
  
  printHeader('✅ ПЕРЕВІРКУ ЗАВЕРШЕНО');
  console.log('\n💡 Поради:\n');
  console.log('  • Якщо сервіси не працюють, запустіть: npm run start:dev');
  console.log('  • Для Docker: docker compose up -d');
  console.log('  • Переконайтесь, що файл .env налаштовано правильно');
  console.log('  • Для RabbitMQ: запустіть docker run -d --name rabbitmq -p 5672:5672 rabbitmq');
  console.log('\n' + cyan('═══════════════════════════════════════════════════\n'));
}

main().catch(err => {
  console.error(red('Критична помилка:'), err);
  process.exit(1);
});