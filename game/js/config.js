// Supabase 專案設定。網址與 anon key 本來就是公開的，資料表全部由 RLS 關閉，只能透過 Edge Function 存取。
// 兩者留空時，網頁以「本機單機模式」執行（讀 game/packs/，只供老師備課與開發測試）。
export const CONFIG = {
  SUPABASE_URL: "https://bnbjixpgvtnkbyfdiuij.supabase.co",
  ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJuYmppeHBndnRua2J5ZmRpdWlqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM3OTIxMzgsImV4cCI6MjEwOTM2ODEzOH0.xT9QBy8m17Nc-7xFOjwDQb0qhRBfCx7yUkCX3qJd2p0",
};
