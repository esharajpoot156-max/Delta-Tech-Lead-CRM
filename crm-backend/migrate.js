// Usage: npm run migrate   (db.json isi folder mein rakhein)
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

(async () => {
  const file = process.argv[2] || path.join(__dirname, 'db.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (Array.isArray(data.entries)) throw new Error('Old "entries" format found: run the OLD server.js once first, then migrate.');

  const client = new MongoClient(process.env.MONGODB_URI);
  try {
    await client.connect();
    const db = client.db(process.env.DB_NAME || 'leadcrm');

    // Safety: never overwrite a database that already has business data
    for (const name of ['users', 'leads', 'vouchers']) {
      if (await db.collection(name).countDocuments()) throw new Error(`"${name}" already has data. Nothing was changed.`);
    }

    for (const name of ['users', 'accounts', 'leads', 'vouchers']) {
      const docs = (data[name] || []).map(({ id, ...rest }) => ({ _id: id, ...rest }));
      if (!docs.length) continue;
      if (name === 'accounts') await db.collection(name).deleteMany({}); // replace seeded defaults
      await db.collection(name).insertMany(docs);
      console.log(`${name}: ${docs.length} / ${await db.collection(name).countDocuments()} copied`);
    }
    if (data.counters) {
      await db.collection('meta').updateOne({ _id: 'counters' }, { $set: { values: data.counters } }, { upsert: true });
    }
    console.log('Migration complete.');
  } finally {
    await client.close();
  }
})().catch((e) => {
  console.error('Migration failed:', e.message);
  process.exit(1);
});
