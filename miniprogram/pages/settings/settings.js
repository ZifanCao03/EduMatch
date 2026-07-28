const db = wx.cloud.database()

Page({
  data: {
    statusBarHeight: 20,

    /* 通知开关 */
    notifications: {
      order: true,
      system: true,
      activity: false
    },

    /* 缓存大小 */
    cacheSize: '0 KB',

    /* 退出确认 */
    showLogoutSheet: false
  },

  onLoad() {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    this.loadSettings()
    this.calcCacheSize()
  },

  /* ========== 加载通知设置 ========== */
  loadSettings() {
    /* 从本地缓存读取通知设置 */
    const saved = wx.getStorageSync('notificationSettings')
    if (saved) {
      this.setData({ notifications: { ...this.data.notifications, ...saved } })
    }
  },

  /* ========== 保存通知设置 ========== */
  saveNotifications(notifications) {
    wx.setStorageSync('notificationSettings', notifications)
  },

  /* ========== 切换通知开关 ========== */
  onToggleNotification(e) {
    const key = e.currentTarget.dataset.key
    const notifications = { ...this.data.notifications }
    notifications[key] = !notifications[key]
    this.setData({ notifications })
    this.saveNotifications(notifications)
  },

  /* ========== 计算缓存大小 ========== */
  calcCacheSize() {
    try {
      const res = wx.getStorageInfoSync()
      const sizeKB = res.currentSize || 0
      const sizeStr = sizeKB < 1024
        ? `${sizeKB} KB`
        : `${(sizeKB / 1024).toFixed(1)} MB`
      this.setData({ cacheSize: sizeStr })
    } catch (e) {
      this.setData({ cacheSize: '未知' })
    }
  },

  /* ========== 清除缓存 ========== */
  onClearCache() {
    wx.showModal({
      title: '清除缓存',
      content: '将清除所有本地缓存数据，你需要重新登录。确定继续？',
      confirmText: '确定清除',
      confirmColor: '#FF3B30',
      success: (res) => {
        if (!res.confirm) return
        try {
          wx.clearStorageSync()
          this.setData({ cacheSize: '0 KB' })
          wx.showToast({ title: '已清除', icon: 'success', duration: 1200 })
          setTimeout(() => {
            wx.reLaunch({ url: '/pages/login/login' })
          }, 1300)
        } catch (e) {
          wx.showToast({ title: '清除失败', icon: 'none' })
        }
      }
    })
  },

  /* ========== 隐私协议 ========== */
  onPrivacy() {
    wx.navigateTo({ url: '/pages/privacy/privacy' })
  },

  /* ========== 用户协议 ========== */
  onUserAgreement() {
    wx.navigateTo({ url: '/pages/agreement/agreement' })
  },

  /* ========== 退出登录 Bottom Sheet ========== */
  onShowLogout() {
    this.setData({ showLogoutSheet: true })
  },

  onHideLogout() {
    this.setData({ showLogoutSheet: false })
  },

  onConfirmLogout() {
    this.setData({ showLogoutSheet: false })
    wx.showModal({
      title: '退出登录',
      content: '退出后需要重新授权登录，确定退出吗？',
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
  },

  /* ========== 导航 ========== */
  onBack() {
    wx.navigateBack()
  }
})
