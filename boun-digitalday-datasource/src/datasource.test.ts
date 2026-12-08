import { describeError } from './datasource';

describe('describeError', () => {
  it('explains an unreachable API', () => {
    const msg = describeError({ status: 502, data: {}, config: { url: '' } }, 'http://api:8090');
    expect(msg).toMatch(/unreachable at http:\/\/api:8090/);
  });
  it('passes through API error messages', () => {
    const msg = describeError({ status: 400, data: { error: 'bad request: x' }, config: { url: '' } }, 'u');
    expect(msg).toBe('Digital Day API error 400: bad request: x');
  });
  it('handles plain errors', () => {
    expect(describeError(new Error('boom'), 'u')).toBe('boom');
  });
});
