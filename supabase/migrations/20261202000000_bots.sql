-- 115/12/2：虛擬學生與登入簡化
-- bot：虛擬學生的理財風格（dca、spread、safe、chase、dip、allin）；null 表示真人。
--      虛擬學生座號從 901 起，不能登入，收盤時由伺服器依風格下單；上榜但不占名次。
-- init_code：登入已改成「班級連結＋座號＋自設 PIN」，不再發初始碼；欄位保留但給預設空字串。
alter table students add column if not exists bot text;
alter table students alter column init_code set default '';
