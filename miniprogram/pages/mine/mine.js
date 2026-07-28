const db = wx.cloud.database()

Page({
  data: {
    avatarUrl: '',
    nickName: '',
    bio: '',
    userId: '',
    showLogoutSheet: false
  },

  onLoad() {
    this.loadUser()
  },

  onShow() {
    this.loadUser()
  },

  /* ========== 加载用户信息 ========== */
  loadUser() {
    const cached = wx.getStorageSync('userInfo') || {}
    this.setData({
      avatarUrl: cached.avatarUrl || '',
      nickName: cached.nickname || cached.nickName || '未设置昵称',
      bio: cached.bio || ''
    })

    // 从云端同步最新数据
    db.collection('users')
      .where({ _openid: '{openid}' })
      .get()
      .then(res => {
        if (res.data && res.data.length > 0) {
          const user = res.data[0]
          wx.setStorageSync('userInfo', user)
          this.setData({
            avatarUrl: user.avatarUrl || cached.avatarUrl || '',
            nickName: user.nickname || user.nickName || '未设置昵称',
            bio: user.bio || '',
            userId: user._id || ''
          })
        }
      })
      .catch(err => {
        console.error('同步用户信息失败：', err)
      })
  },

  /* ========== 模块一：个人信息编辑 ========== */
  onEditProfile() {
    const { userId } = this.data
    const url = userId
      ? `/pages/profile-fill/profile-fill?editMode=1&userId=${userId}`
      : '/pages/profile-fill/profile-fill?editMode=1'
    wx.navigateTo({ url })
  },

  /* ========== 模块二：个人反馈 ========== */
  onFeedback() {
    wx.navigateTo({ url: '/pages/feedback/feedback' })
  },

  /* ========== 模块三：关于我们 ========== */
  onAbout() {
    wx.navigateTo({ url: '/pages/about/about' })
  },

  /* ========== 模块四：退出登录 ========== */
  onShowLogout() {
    this.setData({ showLogoutSheet: true })
  },

  onHideLogout() {
    this.setData({ showLogoutSheet: false })
  },

  onConfirmLogout() {
    this.setData({ showLogoutSheet: false })
    wx.showModal({
      title: '确认退出登录？',
      content: '退出后需要重新授权登录',
      confirmText: '退出',
      confirmColor: '#FF3B30',
      success: (res) => {
        if (!res.confirm) return
        wx.clearStorageSync()
        wx.showToast({ title: '已退出', icon: 'success', duration: 1200 })
        setTimeout(() => {
          wx.reLaunch({ url: '/pages/login/login' })
        }, 1300)
      }
    })
  }
})
