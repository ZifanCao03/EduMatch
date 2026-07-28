Component({
  properties: {
    active: {
      type: String,
      value: 'home'
    }
  },

  data: {
    tabs: [
      { key: 'home', text: '首页', icon: 'home' },
      { key: 'my-orders', text: '我的订单', icon: 'orders' },
      { key: 'messages', text: '消息', icon: 'messages' },
      { key: 'profile', text: '我的', icon: 'profile' }
    ],
    badgeOrders: 0,
    badgeMessages: 0
  },

  lifetimes: {
    attached() {
      this.updateBadges()
    }
  },

  pageLifetimes: {
    show() {
      this.updateBadges()
    }
  },

  methods: {
    updateBadges() {
      const app = getApp()
      this.setData({
        badgeOrders: app.globalData.pendingOrderCount || 0,
        badgeMessages: app.globalData.unreadMsgCount || 0
      })
    },

    onTap(e) {
      const key = e.currentTarget.dataset.key
      const pages = getCurrentPages()
      const current = pages[pages.length - 1]
      if (current && current.route === 'pages/' + key + '/' + key) return
      wx.switchTab({ url: '/pages/' + key + '/' + key })
    }
  }
})
