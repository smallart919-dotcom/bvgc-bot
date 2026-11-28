// pm2 keeps the bot running 24/7 and restarts it if it ever crashes.
//   npm install -g pm2
//   pm2 start ecosystem.config.js
//   pm2 save && pm2 startup      ← start automatically when the computer reboots
module.exports = {
  apps: [{
    name: 'bvgc-bot',
    script: 'index.js',
    autorestart: true,
    restart_delay: 5000,
    max_memory_restart: '400M',
    env: { NODE_ENV: 'production' },
  }],
};
