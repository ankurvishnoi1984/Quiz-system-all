/**
 * Apply ip_address column on participants.
 * Usage: node scripts/add-participant-ip-address.js
 */
require("dotenv").config();
const { sequelize } = require("../src/config/database");
const migration = require("../migrations/20261210140000-add-participant-ip-address");

async function main() {
  try {
    await sequelize.authenticate();
    const queryInterface = sequelize.getQueryInterface();
    const participants = await queryInterface.describeTable("participants");
    if (participants.ip_address) {
      console.log("ip_address column already applied.");
      return;
    }
    await migration.up(queryInterface, sequelize.Sequelize);
    console.log("participant ip_address migration applied.");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
}

main();
