db = db.getSiblingDB('conventioner');

db.createCollection('users');

db.createCollection('markets');
db.markets.createIndex(
  { slug: 1 },
  { name: 'market_slug', unique: true, partialFilterExpression: { slug: { $gt: '' } } },
);

db.createCollection('source_data');
db.createCollection('organizations');
db.createCollection('attendance');

db.createCollection('applications');
db.applications.createIndex({ market_id: 1 });

db.createCollection('floorplan_templates');
db.floorplan_templates.createIndex({ ownerUserId: 1 });
db.floorplan_templates.createIndex({ organizationId: 1 });

db.createCollection('schema_migrations');
['market_document_keys', 'market_slugs', 'market_slugs_unique'].forEach(function (marker) {
  db.schema_migrations.updateOne(
    { _id: marker },
    { $set: { appliedAt: new Date().toISOString() } },
    { upsert: true },
  );
});
