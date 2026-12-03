/** lib/: pure logic. db/: real SQL run against Node's built-in SQLite (see db/__tests__/fakeDb.ts). */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/lib', '<rootDir>/db'],
  testMatch: ['**/*.test.ts'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/$1' },
  transform: { '^.+\\.[jt]sx?$': 'babel-jest' },
};
