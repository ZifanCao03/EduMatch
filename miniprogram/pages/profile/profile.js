const db = wx.cloud.database()

Page({
  data: {
    // 系统信息
    statusBarHeight: 20,
    showBack: false,

    // 用户信息
    userInfo: {
      nickname: '',
      avatarUrl: '',
      school: '',
      major: '',
      grade: '',
      service_area: [],
      realNameVerified: false,
      eliteVerified: false
    },

    // 统计数据
    stats: {
      totalOrders: 0,
      avgRating: '5.0',
      praiseRate: 100,
      monthlyIncome: '0',
      totalIncome: '0'
    }
  },

  onLoad() {
    this.initSystemInfo()
    this.loadUserInfo()
  },

  onShow() {
    // 每次页面显示时刷新数据
    this.loadUserInfo()
  },

  /* ========== 系统信息初始化 ========== */
  initSystemInfo() {
    const systemInfo = wx.getSystemInfoSync()
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    })

    // 如果从其他页面 navigateTo 进来，显示返回按钮
    const pages = getCurrentPages()
    if (pages.length > 1) {
      this.setData({ showBack: true })
    }
  },

  /* ========== 加载用户信息 ========== */
  loadUserInfo() {
    const app = getApp()
    const openid = app.globalData.openid || wx.getStorageSync('openid')
    if (!openid) {
      // 尚未登录，稍后 onShow 重试
      return
    }

    // 先从缓存读取，快速渲染
    const cached = wx.getStorageSync('userInfo') || {}
    if (cached.nickname || cached.nickName || cached.phoneNumber) {
      this.applyUserInfo(cached)
    }

    // 从云端同步最新数据
    db.collection('users')
      .where({ _openid: openid })
      .limit(1)
      .get()
      .then(res => {
        if (res.data && res.data.length > 0) {
          const user = res.data[0]
          wx.setStorageSync('userInfo', user)
          this.applyUserInfo(user)
          this.loadStats(user._id)
        }
      })
      .catch(err => {
        console.error('加载用户信息失败：', err)
      })
  },

  /* ========== 应用用户数据 ========== */
  applyUserInfo(user) {
    const addr = user.location || {}
    this.setData({
      userInfo: {
        nickname: user.nickname || user.nickName || '',
        avatarUrl: user.avatarUrl || '',
        school: user.school || user.school_major || '',
        major: user.major || '',
        grade: user.grade || '',
        address: addr.address || user.address || '',
        service_area: user.service_area || [],
        realNameVerified: user.realNameVerified || false,
        eliteVerified: user.eliteVerified || false
      }
    })
  },

  /* ========== 加载统计数据 ========== */
  loadStats(userId) {
    // 累计接单数
    db.collection('orders')
      .where({
        studentId: userId
      })
      .count()
      .then(res => {
        this.setData({ 'stats.totalOrders': res.total || 0 })
      })
      .catch(() => {})

    // 尝试从用户记录读取缓存的统计字段
    const openid = getApp().globalData.openid || wx.getStorageSync('openid')
    if (!openid) return
    db.collection('users')
      .where({ _openid: openid })
      .limit(1)
      .get()
      .then(res => {
        if (res.data && res.data.length > 0) {
          const user = res.data[0]
          this.setData({
            stats: {
              totalOrders: user.totalOrders || this.data.stats.totalOrders,
              avgRating: user.avgRating || '5.0',
              praiseRate: user.praiseRate != null ? user.praiseRate : 100,
              monthlyIncome: user.monthlyIncome || '0',
              totalIncome: user.totalIncome || user.monthlyIncome || '0'
            }
          })
        }
      })
      .catch(() => {})
  },

  /* ========== 编辑头像 ========== */
  onEditAvatar() {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const tempFilePath = res.tempFilePaths[0]
        // 上传到云存储
        const cloudPath = `avatars/${Date.now()}-${Math.random().toString(36).slice(2)}.png`
        wx.cloud.uploadFile({
          cloudPath,
          filePath: tempFilePath,
          success: uploadRes => {
            const avatarUrl = uploadRes.fileID
            this.setData({ 'userInfo.avatarUrl': avatarUrl })

            // 更新数据库
            const openid = getApp().globalData.openid || wx.getStorageSync('openid')
            if (!openid) return
            db.collection('users').where({ _openid: openid }).limit(1).get().then(userRes => {
              if (userRes.data && userRes.data.length > 0) {
                db.collection('users').doc(userRes.data[0]._id).update({
                  data: { avatarUrl }
                }).then(() => {
                  wx.showToast({ title: '头像已更新', icon: 'success' })
                })
              }
            })
          },
          fail: err => {
            console.error('头像上传失败：', err)
            wx.showToast({ title: '上传失败，请重试', icon: 'none' })
          }
        })
      }
    })
  },

  /* ========== 菜单导航 ========== */
  onNavigate(e) {
    const url = e.currentTarget.dataset.url
    if (!url) return
    wx.navigateTo({ url })
  },

  /* ========== 设置页 ========== */
  onSettings() {
    wx.navigateTo({ url: '/pages/settings/settings' })
  },

  /* ========== 退出登录 ========== */
  onLogout() {
    wx.showModal({
      title: '退出登录',
      content: '退出后需重新登录才能使用，确认退出？',
      confirmText: '确认退出',
      confirmColor: '#ef4444',
      success: (res) => {
        if (res.confirm) {
          const app = getApp()
          app.logout()
        }
      }
    })
  },

  /* ========== 导航返回 ========== */
  onBack() {
    wx.navigateBack()
  }
})
