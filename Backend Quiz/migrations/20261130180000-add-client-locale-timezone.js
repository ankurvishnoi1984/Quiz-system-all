"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable("clients");

    if (!table.default_locale) {
      await queryInterface.addColumn("clients", "default_locale", {
        type: Sequelize.STRING(16),
        allowNull: false,
        defaultValue: "en-US",
        after: "features_enabled"
      });
    }

    if (!table.default_timezone) {
      await queryInterface.addColumn("clients", "default_timezone", {
        type: Sequelize.STRING(64),
        allowNull: false,
        defaultValue: "Asia/Kolkata",
        after: "default_locale"
      });
    }
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable("clients");
    if (table.default_timezone) {
      await queryInterface.removeColumn("clients", "default_timezone");
    }
    if (table.default_locale) {
      await queryInterface.removeColumn("clients", "default_locale");
    }
  }
};
