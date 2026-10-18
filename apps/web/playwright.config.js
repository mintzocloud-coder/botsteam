import{defineConfig}from'@playwright/test';
export default defineConfig({testDir:'./browser-tests',use:{baseURL:'http://127.0.0.1:3117',headless:true},webServer:{command:'npm run dev -- --hostname 127.0.0.1 --port 3117',url:'http://127.0.0.1:3117',reuseExistingServer:false},reporter:'list'});
