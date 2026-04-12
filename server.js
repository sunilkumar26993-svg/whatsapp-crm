const express = require('express');
const fs = require('fs-extra');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static('public'));

// ===== DB =====
const loadDB = () => fs.readJsonSync('./db.json');
const saveDB = (data) => fs.writeJsonSync('./db.json', data, { spaces: 2 });

// ===== USERS =====
const users = require('./users.json');

// ===== WHATSAPP =====
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

let isReady = false;

const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    }
});

// QR
client.on('qr', qr => {
    console.log('Scan QR Code:');
    qrcode.generate(qr, { small: true });
});

// READY (IMPORTANT)
client.on('ready', () => {
    console.log('WhatsApp Connected ✅');
    isReady = true;
});

// ERROR HANDLING
client.on('auth_failure', msg => console.error('Auth failed:', msg));
client.on('disconnected', reason => {
    console.log('Disconnected:', reason);
    isReady = false;
});

// ===== MESSAGE SYSTEM =====
client.on('message', async message => {
    if (!isReady) return;

    const db = loadDB();

    let contact = db.contacts.find(c => c.number === message.from);

    if (!contact) {
        contact = {
            number: message.from,
            name: message.notifyName || "Unknown",
            tags: ["new"],
            messages: [],
            lastMessageTime: Date.now(),
            leadScore: 0
        };
        db.contacts.push(contact);
    }

    contact.messages.push({
        text: message.body,
        date: new Date()
    });

    contact.lastMessageTime = Date.now();

    const msg = message.body.toLowerCase();

    if (msg.includes('price')) contact.leadScore += 2;
    if (msg.includes('order') || msg.includes('buy')) contact.leadScore += 5;
    if (msg.includes('discount')) contact.leadScore += 3;

    if (contact.leadScore >= 5 && !contact.tags.includes('HOT')) {
        contact.tags.push('HOT');
        console.log(`🔥 HOT LEAD: ${contact.name}`);
    }

    let reply = "Thanks 😊 Let me know if you need help!";

    if (msg.includes('hi')) reply = "Hello 👋 Welcome!";
    else if (msg.includes('price')) reply = "Price starts from ₹499.";
    else if (msg.includes('order')) reply = "Please share address.";

    try {
        await message.reply(reply);
    } catch (err) {
        console.error("Reply error:", err);
    }

    saveDB(db);
});

// ===== SAFE SEND FUNCTION =====
async function safeSend(number, text) {
    if (!isReady) return;

    try {
        const chatId = number.includes('@c.us') ? number : number + '@c.us';
        await client.sendMessage(chatId, text);
    } catch (err) {
        console.error("Send error:", err);
    }
}

// ===== FOLLOW-UP =====
setInterval(async () => {
    if (!isReady) return;

    const db = loadDB();
    const now = Date.now();

    for (let contact of db.contacts) {
        const diff = (now - contact.lastMessageTime) / 1000;

        if (contact.tags.includes('HOT') && diff > 60) {
            await safeSend(contact.number, "Hi 😊 still interested?");
            contact.lastMessageTime = Date.now();
        }
    }

    saveDB(db);
}, 30000);

// ===== API =====
app.get('/contacts', (req, res) => {
    res.json(loadDB().contacts);
});

app.post('/send', async (req, res) => {
    const { number, message } = req.body;

    await safeSend(number, message);

    res.json({ status: 'sent' });
});

app.get('/analytics', (req, res) => {
    const db = loadDB();

    const totalContacts = db.contacts.length;
    const hotLeads = db.contacts.filter(c => c.tags.includes('HOT')).length;

    let totalMessages = 0;
    db.contacts.forEach(c => totalMessages += c.messages.length);

    res.json({ totalContacts, hotLeads, totalMessages });
});

app.post('/login', (req, res) => {
    const { username, password } = req.body;
    const user = users.find(u => u.username === username && u.password === password);
    res.json({ success: !!user });
});

// START
client.initialize();

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});