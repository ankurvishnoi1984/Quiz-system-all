const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/database");

const Session = sequelize.define(
  "sessions",
  {
    session_id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    dept_id: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    host_id: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    session_admin_user_id: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    session_admin_password_is_default: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    title: {
      type: DataTypes.STRING(255),
      allowNull: false
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    scheduled_date: {
      type: DataTypes.DATEONLY,
      allowNull: true
    },
    scheduled_time: {
      type: DataTypes.STRING(5),
      allowNull: true
    },
    auto_end_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    auto_end_date: {
      type: DataTypes.DATEONLY,
      allowNull: true
    },
    auto_end_time: {
      type: DataTypes.STRING(5),
      allowNull: true
    },
    timezone: {
      type: DataTypes.STRING(64),
      allowNull: false,
      defaultValue: "Asia/Kolkata"
    },
    session_code: {
      type: DataTypes.CHAR(6),
      allowNull: false,
      unique: true
    },
    status: {
      type: DataTypes.ENUM("draft", "live", "paused", "completed", "archived"),
      allowNull: true,
      defaultValue: "draft"
    },
    join_type: {
      type: DataTypes.ENUM('name', 'anonymous', 'name_email', 'name_mobile', 'name_email_mobile'),
      allowNull: false,
      defaultValue: 'name'
    },
    join_otp_required: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    join_allowlist_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    join_allowlist: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: null
    },
    customer_match_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    customer_match_wc_code: {
      type: DataTypes.STRING(32),
      allowNull: true,
      defaultValue: null
    },
    customer_match_zones: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: null
    },
    password_hash: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    max_participants: {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: 2000
    },
    show_results_to_participants: {
      type: DataTypes.BOOLEAN,
      allowNull: true,
      defaultValue: true
    },
    allow_late_join: {
      type: DataTypes.BOOLEAN,
      allowNull: true,
      defaultValue: false
    },
    join_locked: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    tab_switch_detection_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    tab_switch_block_after: {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: null
    },
    single_device_join_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    auto_email_report_on_end: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    report_email_sent_at: {
      type: DataTypes.DATE,
      allowNull: true
    },
    leaderboard_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: true,
      defaultValue: false
    },
    current_rankings_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    leaderboard_top_n: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 10
    },
    survey_results_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    show_participant_count: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    show_session_title: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    show_app_logo: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    show_question_leaderboard: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    participant_navigation_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    quiz_total_time_minutes: {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: null
    },
    quiz_total_question_timers_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    quiz_total_time_synced: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    random_question_order_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    builder_mode: {
      type: DataTypes.ENUM("normal", "advanced"),
      allowNull: false,
      defaultValue: "normal"
    },
    questions_per_participant: {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: null
    },
    advanced_selection_mode: {
      type: DataTypes.ENUM("random_all", "random_from_selected"),
      allowNull: false,
      defaultValue: "random_all"
    },
    response_time_score_bands: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: null
    },
    advanced_active_slot: {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: null
    },
    participant_theme: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "default"
    },
    participant_theme_custom: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: null
    },
    qr_code_url: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    logo_url: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    session_logo_placement: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "both"
    },
    waiting_screen_image_url: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    waiting_screen_media_type: {
      type: DataTypes.STRING(32),
      allowNull: true
    },
    thanks_screen_image_url: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    certificate_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    certificate_template_url: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    certificate_custom_font_url: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    certificate_name_layout: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: null
    },
    certificate_download_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    present_mode_settings: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: null
    },
    present_theme_mode: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "mirror_participant"
    },
    present_theme: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "default"
    },
    present_theme_custom: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: null
    },
    last_activity_at: {
      type: DataTypes.DATE,
      allowNull: true
    },
    started_at: {
      type: DataTypes.DATE,
      allowNull: true
    },
    ended_at: {
      type: DataTypes.DATE,
      allowNull: true
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: true
    },
    updated_at: {
      type: DataTypes.DATE,
      allowNull: true
    }
  },
  {
    tableName: "sessions",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at"
  }
);

module.exports = Session;