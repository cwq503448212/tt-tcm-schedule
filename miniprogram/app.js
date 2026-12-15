// app.js
App({
  onLaunch: function () {
    if (!wx.cloud) {
      console.error("请使用 2.2.3 或以上的基础库以使用云能力");
      return;
    }
    this.globalData = {
      // 云开发环境 ID（如需切换环境改这里）
      env: "long-cow-d4gxpxb2ae6d182ed",
    };
    wx.cloud.init({
      env: this.globalData.env,
      traceUser: true,
    });
  },
});
