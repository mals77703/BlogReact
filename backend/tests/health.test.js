const request = require('supertest');
const app = require('../src/server');

describe('API basics', () => {
  it('GET /healthz returns ok', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
  });
  it('rejects post creation without a token', async () => {
    const res = await request(app).post('/api/posts').send({});
    expect(res.status).toBe(401);
  });
});
