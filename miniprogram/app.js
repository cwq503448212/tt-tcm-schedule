// app.js
App({
  globalData: {
    // 云开发环境 ID（如需切换环境改这里）
    env: "long-cow-d4gxpxb2ae6d182ed",
    // 当前用户权限状态（auth 云函数返回），启动页与排班页共用
    auth: null,
    authAt: 0,
  },

  onLaunch: function () {
    if (!wx.cloud) {
      console.error("请使用 2.2.3 或以上的基础库以使用云能力");
      return;
    }
    wx.cloud.init({
      env: this.globalData.env,
      traceUser: true,
    });
  },
});
