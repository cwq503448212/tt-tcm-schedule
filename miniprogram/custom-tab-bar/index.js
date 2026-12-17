// custom-tab-bar/index.js
// 自绘底部导航：图标用纯 CSS 绘制，不依赖图片资源
Component({
  data: {
    selected: 0,
    list: [
      { pagePath: "/pages/index/index", text: "排班", icon: "grid" },
      { pagePath: "/pages/stats/stats", text: "数据", icon: "chart" },
      { pagePath: "/pages/mine/mine", text: "我的", icon: "user" },
    ],
  },

  methods: {
    onTap(e) {
      const index = Number(e.currentTarget.dataset.index);
      const item = this.data.list[index];
      if (!item || index === this.data.selected) return;
      wx.switchTab({ url: item.pagePath });
    },
  },
});
