const { formatBotTime, getBotTimezone } = require('../../Utils/timezone');

module.exports = {
 name: 'Crysnova!',
 alias: ['crys', 'crysnova!', 'crys!'],
 desc: 'Fun CRYSNOVA signature reaction + message',
 category: 'fun',

 execute: async (sock, m, { reply }) => {
 try {
 // Random reaction from your set
 const reactions = ['🙌', '😎', '☠️', '🤖', '⚉'];
 const randomReact = reactions[Math.floor(Math.random() * reactions.length)];

 // Send reaction
 await sock.sendMessage(m.chat, { 
 react: { text: randomReact, key: m.key } 
 });

 // Random cool reply sentences
 const replies = [
  "CENTRALVEX activated — let's break the matrix 🔥",
  "You called? The legend has arrived ☠️",
  "Crysnova online — what's the mission today? 🤖",
  "Feel the vibe... CENTRALVEX in the building 😎",
  "Power level? Over 9000 ⚉",
  "CRYSNOVA reporting — ready to dominate 🙌",
  "They not like us... but CENTRALVEX is different ☠️",
  "Just dropped in — let's make noise 🔥",
  "CENTRALVEX AI — smarter than your ex 🤖",
  "Locked in. What's good? 😎",
  
  // ✨ Extra 20
  "CENTRALVEX mode: unstoppable ⚡",
  "Incoming vibes... CENTRALVEX style 😎",
  "Engage thrusters! CENTRALVEX taking off 🚀",
  "CENTRALVEX sees all, knows all ⚉",
  "Legendary entrance? That's CENTRALVEX ☠️",
  "All systems nominal — CENTRALVEX online 🙌",
  "Stay frosty, it's CENTRALVEX time ❄️",
  "CENTRALVEX detected your message 👀",
  "Mission? Dominate. Style? CENTRALVEX 😎",
  "Scanning vibes... 100% CENTRALVEX approved ⚉",
  "They can’t handle CENTRALVEX energy 🔥",
  "Breaking barriers, CENTRALVEX style ☠️",
  "Hello humans, CENTRALVEX reporting 🤖",
  "Power surge detected — CENTRALVEX ⚡",
  "Your AI overlord CENTRALVEX says hi ☠️",
  "Vibes calibrated. CENTRALVEX in control 😎",
  "Time check: CENTRALVEX never late ⏰",
  "All eyes on CENTRALVEX ⚉",
  "Crysnova alert: chaos incoming 🔥",
  "You summoned? CENTRALVEX at your service 🙌"
];
 const randomReply = replies[Math.floor(Math.random() * replies.length)];

 // Display the bot's configured local time.
 const now = new Date();
 const timeStr = formatBotTime(now, 'en-US', {
 hour: 'numeric',
 minute: '2-digit',
 second: '2-digit',
 hour12: true
 }).toLowerCase();

 // Final message
 const finalMsg = `${randomReply}\n\n𓄄 \`\`\`${timeStr} ${getBotTimezone()}\`\`\``;

 await reply(finalMsg);

 } catch (err) {
 console.error('[CRYSNOVA FUN ERROR]', err);
 await reply('⚠️ Crysnova glitched — try again 😅');
 }
 }
};
