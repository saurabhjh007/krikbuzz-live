import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';

const email = (process.argv[2] || '').trim().toLowerCase();

if (!email || !email.includes('@')) {
  console.error('Usage: node scripts/promoteAdmin.js <existing-user-email>');
  process.exit(1);
}

const run = async () => {
  await connectDB(env.mongodbUri);
  const user = await User.findOneAndUpdate(
    { email },
    { $set: { role: 'ADMIN' } },
    { returnDocument: 'after' }
  );

  if (!user) {
    console.error(`User not found: ${email}`);
    process.exitCode = 1;
  } else {
    console.log(`Promoted ${user.email} (${user.name}) to ADMIN.`);
  }
};

run()
  .catch((error) => {
    console.error('Failed to promote user:', error.message);
    process.exitCode = 1;
  })
  .finally(() => disconnectDB());
