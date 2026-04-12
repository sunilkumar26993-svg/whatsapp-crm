const express = require('express');
const fs = require('fs-extra');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static('public'));

// ===== CHECK ENVIRONMENT =====
const isRender = process.env.RENDER === "true";

// ===== DATABASE =====
const loadDB = () => fs.readJsonSync('./db.json');
const saveDB = (data) => fs.writeJsonSync('./db.json', data, { spaces: 2 });

// ===== USERS =====
const users = require('./users.json');

// ===== WHATSAPP SETUP (ONLY LOCAL) =====
let client = null;

if (!isRender) {
    const { Client, LocalAuth } = require('whatsapp-web.js');
    const qrcode = require('qrcode-terminal');

    client = new Client({
        authStrategy: new LocalAuth()
    });

    client.on('qr', qr => {
        console.log('Scan QR Code:');
        qrcode.generate(qr, { small: true });
    });

    client.on('ready', () => {
        console.log('WhatsApp Connected ✅');
    });

    client.on('message', async message => {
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

        // Save message
        contact.messages.push({
            text: message.body,
            date: new Date()
        });

        contact.lastMessageTime = Date.now();

        const msg = message.body.toLowerCase();

        // ===== LEAD SCORING =====
        if (msg.includes('price')) contact.leadScore += 2;
        if (msg.includes('order') || msg.includes('buy')) contact.leadScore += 5;
        if (msg.includes('discount')) contact.leadScore += 3;

        // ===== TAGGING =====
        if (contact.leadScore >= 5 && !contact.tags.includes('HOT')) {
            contact.tags.push('HOT');
            console.log(`🔥 HOT LEAD: ${contact.name}`);
        }

        // ===== SMART REPLY =====
        let reply = "Thanks 😊 Let me know if you need help!";

        if (msg.includes('hi') || msg.includes('hello')) {
            reply = "Hello 👋 Welcome! How can I help you today?";
        } else if (msg.includes('price')) {
            reply = "Our price starts from ₹499. Would you like details?";
        } else if (msg.includes('discount')) {
            reply = "Yes 😊 Special discount available today!";
        } else if (msg.includes('order') || msg.includes('buy')) {
            reply = "Great 👍 Please share your name & address to confirm order.";
        }

        try {
            await message.reply(reply);
        } catch (err) {
            console.error(err);
        }

        saveDB(db);
    });

    // ===== FOLLOW-UP SYSTEM =====
    setInterval(async () => {
        const db = loadDB();
        const now = Date.now();

        for (let contact of db.contacts) {
            const diff = (now - contact.lastMessageTime) / 1000;

            if (contact.tags.includes('HOT') && diff > 60) {
                try {
                    await client.sendMessage(contact.number, "Hi 😊 Just checking — are you still interested?");
                    contact.lastMessageTime = Date.now();
                } catch (err) {
                    console.error(err);
                }
            }
        }

        saveDB(db);
    }, 30000);

    client.initialize();

} else {
    console.log("Running on Render (WhatsApp disabled)");
}

// ===== API =====
app.get('/contacts', (req, res) => {
    res.json(loadDB().contacts);
});

app.post('/send', async (req, res) => {
    const { number, message } = req.body;

    try {
        if (client) {
            const chatId = number.includes('@c.us') ? number : number + '@c.us';
            await client.sendMessage(chatId, message);
        }

        res.json({ status: 'sent (local only if WhatsApp connected)' });
    } catch {
        res.status(500).json({ error: 'failed' });
    }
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

// ===== START SERVER =====
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});