"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable("sessions");

    if (!table.timezone) {
      await queryInterface.addColumn("sessions", "timezone", {
        type: Sequelize.STRING(64),
        allowNull: false,
        defaultValue: "Asia/Kolkata",
        after: "auto_end_time"
      });
    }
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable("sessions");
    if (table.timezone) {
      await queryInterface.removeColumn("sessions", "timezone");
    }
  }
};
