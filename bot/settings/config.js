const { getVar } = require('../src/Plugin/configManager');
const env = (key, fallback) => process.env[key] ?? getVar(key, fallback);
module.exports = {
  owner: env('OWNER_NUMBER', '6285726893424'),
  ownerNumber: env('OWNER_NUMBER', '6285726893424'),
  prefix: env('PREFIX', '.'),
  botName: 'CENTRALVEX BOT',
  packname: 'CENTRALVEX BOT',
  author: 'CENTRALVEX',
  api: {},
  settings: {},
  session: '',
  public: true
};
