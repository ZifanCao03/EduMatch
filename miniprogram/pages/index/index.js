Page({
  data: {
    userInfo: {}
  },

  onLoad() {
    // 读取缓存中的用户信息
    const userInfo = wx.getStorageSync('userInfo') || {}
    const role = wx.getStorageSync('userRole')

    // 未登录则跳回登录页
    if (!userInfo.nickName || !role) {
      wx.redirectTo({ url: '/pages/login/login' })
      return
    }

    this.setData({ userInfo })
  }
})
