CREATE TABLE IF NOT EXISTS scheduled_posts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  bot_id VARCHAR(255) NOT NULL,
  scheduled_time DATETIME NOT NULL,
  status ENUM('scheduled', 'running', 'completed', 'failed') NOT NULL DEFAULT 'scheduled'
);
