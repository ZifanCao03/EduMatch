Page({
  onLoad() {
    // 中介端已迁移至独立Web应用，小程序仅保留教员端
    const role = 'teacher'
    wx.setStorageSync('userRole', role)
    const userInfo = wx.getStorageSync('userInfo') || {}
    userInfo.role = role
    wx.setStorageSync('userInfo', userInfo)

    // 检查是否已填写过画像
    const cached = wx.getStorageSync('userInfo') || {}
    if (cached.teachingList && cached.teachingList.length) {
      wx.switchTab({ url: '/pages/hall/hall' })
    } else {
      wx.redirectTo({ url: '/pages/profile-fill/profile-fill' })
    }
  }
})
