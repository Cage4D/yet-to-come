import { visit } from './visit';

/** Runs on the Ghost: node run-visit.mjs '{"runner":"node-test",...}'. Prints one JSON event a line. */
await visit(JSON.parse(process.argv[2]!), (message) => process.stdout.write(JSON.stringify(message) + '\n'));
