App({
  onLaunch: function () {
    // ====== CloudBase 初始化 ======
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力')
    } else {
      wx.cloud.init({
        env: 'cloud1-d7g1xa55a6ed3d807',
        traceUser: true
      })
    }

    // ====== 隐私协议授权监听（2023年9月起强制要求）======
    if (typeof wx.onNeedPrivacyAuthorization === 'function') {
      wx.onNeedPrivacyAuthorization((resolve, eventInfo) => {
        console.log('[隐私] 触发隐私授权请求:', eventInfo.referrer)
        // 存储 resolve 函数，由隐私弹窗组件调用
        this._privacyResolve = resolve

        // 找到当前活跃的隐私弹窗组件并显示
        const pages = getCurrentPages()
        const currentPage = pages[pages.length - 1]
        if (currentPage && currentPage.selectComponent) {
          const privacy = currentPage.selectComponent('#privacy-popup')
          if (privacy && privacy.show) {
            privacy.show()
          } else {
            // 降级：直接调用 resolve
            console.warn('[隐私] 未找到隐私弹窗组件，直接放行')
            resolve({ event: 'agree', buttonId: 'auto' })
            this._privacyResolve = null
          }
        } else {
          resolve({ event: 'agree', buttonId: 'auto' })
          this._privacyResolve = null
        }
      })
    }

    // ====== 尝试恢复登录态 ======
    this.restoreLoginState()
  },

  // ====== 全局数据 ======
  globalData: {
    /** 当前用户信息（来自 users 集合） */
    userInfo: null,
    /** 当前用户 openid */
    openid: null,
    /** 登录凭证（openid，用于快速判断登录态） */
    loginToken: null,
    /** 未读消息数 */
    unreadMsgCount: 0,
    /** 待处理订单数 */
    pendingOrderCount: 0,
    /** 教员画像缓存 */
    profile: null
  },

  // ====== 隐私授权中间变量 ======
  _privacyResolve: null,
  _privacyComponent: null,

  // ====== 恢复登录态 ======
  restoreLoginState: function () {
    const token = wx.getStorageSync('loginToken')
    const userInfo = wx.getStorageSync('userInfo')
    const openid = wx.getStorageSync('openid')

    if (token && userInfo) {
      // 从缓存恢复
      this.globalData.loginToken = token
      this.globalData.userInfo = userInfo
      this.globalData.openid = openid || ''
      console.log('[登录态] 已从缓存恢复:', openid)
    } else {
      console.log('[登录态] 未登录，等待用户授权')
    }
  },

  // ====== 退出登录 ======
  logout: function () {
    // 清除 globalData
    this.globalData.userInfo = null
    this.globalData.openid = null
    this.globalData.loginToken = null
    this.globalData.profile = null

    // 清除本地缓存
    wx.removeStorageSync('loginToken')
    wx.removeStorageSync('userInfo')
    wx.removeStorageSync('openid')
    wx.removeStorageSync('privacyAgreed')

    console.log('[登录态] 已退出登录')

    // 跳转到登录页
    wx.reLaunch({
      url: '/pages/login/login'
    })
  },

  // ====== 检查是否已登录 ======
  isLoggedIn: function () {
    return !!(this.globalData.loginToken && this.globalData.userInfo)
  },

  // ====== 获取云数据库引用 ======
  getDb: function () {
    return wx.cloud.database()
  },

  // ====== 获取当前用户信息 ======
  getUser: function () {
    return this.globalData.userInfo || this.globalData.profile
  },

  // ====== 同步用户信息到缓存 ======
  syncUserInfo: function (userInfo) {
    this.globalData.userInfo = userInfo
    this.globalData.profile = userInfo
    wx.setStorageSync('userInfo', userInfo)
  }
})
