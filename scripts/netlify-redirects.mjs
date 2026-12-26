// Writes dist/_redirects for Netlify: proxy /api/* to the DeepMeter server (Render) and
// send front-end routes to the React app. Set API_ORIGIN in Netlify, e.g. https://classpulse.onrender.com
import fs from 'node:fs';

const origin = (process.env.API_ORIGIN ?? '').replace(/\/+$/, '');
if (!/^https:\/\/[^/]+$/.test(origin)) {
  console.error('API_ORIGIN must be set to the server URL, e.g. https://classpulse.onrender.com');
  process.exit(1);
}
const rules = [
  `/api/*      ${origin}/api/:splat  200!`,
  '/login      /index.html  200',
  '/join       /index.html  200',
  '/join/*     /index.html  200',
  '/q/*        /index.html  200',
  '/c          /index.html  200',
  '/c/*        /index.html  200',
  '/C/*        /index.html  200', // the squares on certificates use capitals
  '/edit/*     /index.html  200',
  '/present/*  /index.html  200',
  '/results/*  /index.html  200',
];
fs.writeFileSync('dist/_redirects', rules.join('\n') + '\n');
console.log(`[netlify] /api/* -> ${origin}`);
