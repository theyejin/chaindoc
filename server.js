const express = require('express');
const Database = require('better-sqlite3');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const db = new Database('database.db');

// --- 数据库初始化 ---
db.prepare(`CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, parent_id INTEGER DEFAULT 0, sort_order INTEGER DEFAULT 0)`).run();
db.prepare(`CREATE TABLE IF NOT EXISTS docs (id INTEGER PRIMARY KEY AUTOINCREMENT, cat_id INTEGER, title TEXT, content TEXT, publish_date TEXT, show_date INTEGER DEFAULT 0, sort_order INTEGER DEFAULT 0)`).run();
db.prepare(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`).run();

// 初始化系统标题
const existingTitle = db.prepare("SELECT value FROM settings WHERE key = 'site_title'").get();
if (!existingTitle) db.prepare("INSERT INTO settings (key, value) VALUES ('site_title', 'DOCS CENTER')").run();

// 自动补全字段
try { db.prepare("ALTER TABLE categories ADD COLUMN sort_order INTEGER DEFAULT 0").run(); } catch(e){}
try { db.prepare("ALTER TABLE docs ADD COLUMN sort_order INTEGER DEFAULT 0").run(); } catch(e){}

app.use(express.json());
app.use(express.static('public'));
app.use('/uploads', express.static('public/uploads'));

app.use(session({
    secret: 'zen-secret',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 30 * 24 * 60 * 60 * 1000, httpOnly: true, path: '/' }
}));

const auth = (req, res, next) => { if (req.session.isLoggedIn) next(); else res.status(401).json({ message: 'Unauthorized' }); };

// --- 系统设置 API ---
app.get('/api/settings', (req, res) => {
    const title = db.prepare("SELECT value FROM settings WHERE key = 'site_title'").get();
    res.json({ site_title: title ? title.value : 'DOCS' });
});

app.post('/api/settings', auth, (req, res) => {
    db.prepare("UPDATE settings SET value = ? WHERE key = 'site_title'").run(req.body.site_title);
    res.json({ status: 'success' });
});

// --- 图片上传 ---
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dir = 'public/uploads';
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: (req, file, cb) => { cb(null, Date.now() + path.extname(file.originalname)); }
});
const upload = multer({ storage });
app.post('/api/editor/upload', auth, upload.array('file[]'), (req, res) => {
    const succMap = {};
    req.files.forEach(file => { succMap[file.originalname] = `/uploads/${file.filename}`; });
    res.json({ code: 0, msg: "Success", data: { errFiles: [], succMap } });
});

// --- 基础 API ---
app.post('/api/login', (req, res) => {
    if (req.body.username === 'admin' && req.body.password === '123456') { req.session.isLoggedIn = true; res.json({ status: 'success' }); } 
    else res.status(401).json({ status: 'fail' });
});
app.get('/api/check-auth', (req, res) => res.json({ loggedIn: !!req.session.isLoggedIn }));
app.post('/api/logout', (req, res) => { req.session.destroy(); res.json({ status: 'success' }); });

// --- 栏目 API ---
app.get('/api/categories', (req, res) => res.json(db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC').all()));
app.post('/api/categories', auth, (req, res) => {
    db.prepare('INSERT INTO categories (name, parent_id, sort_order) VALUES (?, ?, ?)').run(req.body.name, req.body.parent_id || 0, req.body.sort_order || 0);
    res.json({ status: 'success' });
});
app.put('/api/categories/:id', auth, (req, res) => {
    db.prepare('UPDATE categories SET name=?, parent_id=?, sort_order=? WHERE id=?').run(req.body.name, req.body.parent_id || 0, req.body.sort_order || 0, req.params.id);
    res.json({ status: 'success' });
});
app.delete('/api/categories/:id', auth, (req, res) => {
    db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
    db.prepare('DELETE FROM docs WHERE cat_id = ?').run(req.params.id);
    res.json({ status: 'success' });
});

// --- 文章 API ---
app.get('/api/docs', (req, res) => {
    res.json(db.prepare(`SELECT docs.*, categories.name as cat_name FROM docs JOIN categories ON docs.cat_id = categories.id ORDER BY docs.sort_order ASC, docs.id DESC`).all());
});
app.get('/api/docs/:id', (req, res) => res.json(db.prepare('SELECT * FROM docs WHERE id = ?').get(req.params.id)));
app.post('/api/save-doc', auth, (req, res) => {
    const { title, cat_id, content, publish_date, show_date, sort_order } = req.body;
    db.prepare(`INSERT INTO docs (title, cat_id, content, publish_date, show_date, sort_order) VALUES (?, ?, ?, ?, ?, ?)`).run(title, cat_id, content, publish_date, show_date ? 1 : 0, sort_order || 0);
    res.json({ status: 'success' });
});
// 修改文章接口
app.put('/api/save-doc/:id', auth, (req, res) => {
    const { title, cat_id, content, publish_date, sort_order } = req.body;
    try {
        const result = db.prepare(`
            UPDATE docs 
            SET title = ?, cat_id = ?, content = ?, publish_date = ?, sort_order = ? 
            WHERE id = ?
        `).run(title, cat_id, content, publish_date, sort_order || 0, req.params.id);
        
        if (result.changes > 0) {
            res.json({ status: 'success' });
        } else {
            res.status(404).json({ status: 'fail', message: '未找到该文章' });
        }
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
});
app.delete('/api/docs/:id', auth, (req, res) => { db.prepare('DELETE FROM docs WHERE id = ?').run(req.params.id); res.json({ status: 'success' }); });

app.listen(3000, '0.0.0.0', () => console.log('Server: http://localhost:3000'));