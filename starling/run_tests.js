const { execSync } = require('child_process');
try {
  const output = execSync('npx jest src/modules/products/__tests__ --no-cache', { encoding: 'utf8' });
  console.log(output);
} catch (error) {
  console.log(error.stdout);
  console.log(error.stderr);
}
