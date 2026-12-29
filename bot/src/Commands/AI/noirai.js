'use strict';
// .noirai : AI chat. Logika aslinya ada di noirai.core.cjs (bukan .js supaya tidak dimuat sebagai command sendiri);
// di sini hanya nama command dan aliasnya yang diganti jadi Noir AI.

const core = require('./noirai.core.cjs');

module.exports = {
    ...core,
    name: 'noirai',
    alias: ['noir', ...(Array.isArray(core.alias) ? core.alias : []).filter(a => !/crys|cody/i.test(String(a)))],
    desc: 'Ngobrol dengan Noir AI',
    category: 'AI'
};
