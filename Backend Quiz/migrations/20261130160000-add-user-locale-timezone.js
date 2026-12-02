"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable("users");

    if (!table.locale) {
      await queryInterface.addColumn("users", "locale", {
        type: Sequelize.STRING(16),
        allowNull: false,
        defaultValue: "en-US",
        after: table.marketing_opt_in_at ? "marketing_opt_in_at" : "email_verified_at"
      });
    }

    if (!table.timezone) {
      await queryInterface.addColumn("users", "timezone", {
        type: Sequelize.STRING(64),
        allowNull: false,
        defaultValue: "Asia/Kolkata",
        after: "locale"
      });
    }
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable("users");
    if (table.timezone) {
      await queryInterface.removeColumn("users", "timezone");
    }
    if (table.locale) {
      await queryInterface.removeColumn("users", "locale");
    }
  }
};
