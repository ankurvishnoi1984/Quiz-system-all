"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const participants = await queryInterface.describeTable("participants");
    if (!participants.ip_address) {
      await queryInterface.addColumn("participants", "ip_address", {
        type: Sequelize.STRING(45),
        allowNull: true
      });
    }
  },

  async down(queryInterface) {
    const participants = await queryInterface.describeTable("participants");
    if (participants.ip_address) {
      await queryInterface.removeColumn("participants", "ip_address");
    }
  }
};
