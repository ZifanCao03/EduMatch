const db = wx.cloud.database()
const _ = db.command

Page({
  data: {
    // 状态栏高度（自定义导航栏用）
    statusBarHeight: 44,

    // 用户问候
    greetingName: '王同学',
    avatarInitial: '王',

    // 统计数据
    highestMatch: 0,
    todayRecommendations: 0,
    totalOrders: 0,

    // 智能推荐列表
    recommendations: [],

    // 订单广场
    allOrders: [],
    filteredOrders: [],

    // 筛选
    currentFilter: '全部',
    filterChips: ['全部', '数学', '英语', '物理', '语文', '化学', '¥200+'],

    // 状态
    loading: true
  },

  /* ========== 生命周期 ========== */
  onLoad() {
    const sysInfo = wx.getSystemInfoSync()
    // 状态栏高度 (px) 转 rpx (iPhone 6 基准: 1px = 2rpx)
    this.setData({
      statusBarHeight: Math.round(sysInfo.statusBarHeight * 2)
    })
    this.loadUserInfo()
    this.startWatching()
  },

  onShow() {
    // 页面显示时重连监听（若之前 onHide 已关闭）
    if (!this._watcher) {
      this.startWatching()
    }
  },

  onHide() {
    // 切后台时关闭监听，节省资源
    this.stopWatching()
  },

  onUnload() {
    this.stopWatching()
  },

  onPullDownRefresh() {
    this.startWatching()
    setTimeout(() => wx.stopPullDownRefresh(), 1000)
  },

  /* ========== 数据库实时监听 ========== */
  startWatching() {
    this.stopWatching()
    this.setData({ loading: true })

    /* 先做一次性查询诊断数据可访问性 */
    db.collection('orders')
      .where({ status: _.in(['recruiting', '待匹配']) })
      .orderBy('createTime', 'desc')
      .limit(50)
      .get()
      .then(diagRes => {
        console.log('[home] 诊断查询成功，订单数：', (diagRes.data || []).length)
        if (diagRes.data && diagRes.data.length > 0) {
          console.log('[home] 首条订单样例：', JSON.stringify(diagRes.data[0]).substring(0, 200))
        }
      })
      .catch(diagErr => {
        console.error('[home] 诊断查询失败（可能是权限问题）：', diagErr)
        wx.showToast({
          title: '数据加载失败，请检查数据库权限',
          icon: 'none',
          duration: 4000
        })
      })

    this._watcher = db.collection('orders')
      .where({
        status: _.in(['recruiting', '待匹配'])
      })
      .orderBy('createTime', 'desc')
      .limit(50)
      .watch({
        onChange: (snapshot) => {
          const docs = snapshot.docs || []
          console.log('[home] watcher onChange, docs:', docs.length)
          /* 跳过空快照，避免覆盖已加载的数据 */
          if (docs.length === 0 && this.data.allOrders.length > 0) return

          const allOrders = docs.map((order, index) => ({
            ...order,
            applicantCount: Math.floor(Math.random() * 5) + 1 // 模拟已申请人数
          }))

          // 构建推荐列表（取前 5 条 + 模拟匹配度）
          const recommendations = allOrders.slice(0, 5).map((order, idx) => {
            const matchScore = 85 + Math.floor(Math.random() * 12) // 85~96
            const commuteMinutes = 15 + Math.floor(Math.random() * 30) // 15~44
            const isUrgent = idx === 0 || order.remark === '急聘'

            return {
              ...order,
              matchScore,
              commuteTime: commuteMinutes + '分钟',
              timeMatch: commuteMinutes <= 30 ? '通勤便捷' : '时间吻合',
              isUrgent
            }
          })

          const highestMatch = recommendations.length > 0
            ? Math.max(...recommendations.map(r => r.matchScore))
            : 0

          const currentFilter = this.data.currentFilter
          const filteredOrders = this._applyFilter(allOrders, currentFilter)

          this.setData({
            allOrders,
            recommendations,
            filteredOrders,
            highestMatch,
            todayRecommendations: recommendations.length,
            totalOrders: allOrders.length,
            loading: false
          })
        },
        onError: (err) => {
          console.error('实时监听首页订单失败：', err)
          this.setData({ loading: false })
          wx.showToast({
            title: '实时数据连接失败，请下拉刷新',
            icon: 'none',
            duration: 3000
          })
        }
      })
  },

  stopWatching() {
    if (this._watcher) {
      this._watcher.close()
      this._watcher = null
    }
  },

  /**
   * 加载当前用户信息，更新问候语
   */
  async loadUserInfo() {
    try {
      const openid = (getApp().globalData.openid) || wx.getStorageSync('openid')
      if (!openid) return
      const res = await db.collection('users').where({ _openid: openid }).limit(1).get()
      if (res.data && res.data.length > 0) {
        const user = res.data[0]
        const nickname = user.nickname || '同学'
        this.setData({
          greetingName: nickname,
          avatarInitial: nickname.charAt(0)
        })
      }
    } catch (err) {
      console.error('获取用户信息失败:', err)
    }
  },

  /* ========== 事件处理 ========== */

  /**
   * 筛选订单
   */
  filterOrders(e) {
    const filter = e.currentTarget.dataset.filter
    if (filter === this.data.currentFilter) return

    this.setData({
      currentFilter: filter,
      filteredOrders: this._applyFilter(this.data.allOrders, filter)
    })
  },

  /**
   * 跳转订单详情
   */
  navigateToDetail(e) {
    const id = e.currentTarget.dataset.id
    if (!id) {
      wx.showToast({ title: '订单信息异常', icon: 'none' })
      return
    }
    wx.navigateTo({
      url: `/pages/order-detail/order-detail?id=${id}`
    })
  },

  /* ========== 私有方法 ========== */

  /**
   * 根据筛选项过滤订单
   */
  _applyFilter(orders, filter) {
    if (filter === '全部') return orders
    if (filter === '¥200+') {
      return orders.filter(o => (o.price_min || 0) >= 200)
    }
    // 按科目筛选
    return orders.filter(o => o.subject === filter)
  }
})
