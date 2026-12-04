const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

process.env.ASMS_API_DATABASE_URL ||= process.env.DATABASE_URL;
process.env.ASMS_API_DIRECT_URL ||= process.env.DIRECT_URL;

const prismaCli = require.resolve('../node_modules/prisma/build/index.js');
process.argv = [process.argv[0], prismaCli, ...process.argv.slice(2)];
require(prismaCli);
