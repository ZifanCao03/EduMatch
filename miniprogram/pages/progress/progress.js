const db = wx.cloud.database()

Page({
  data: {
    userInfo: {},
    activeTab: 'all',
    tabs: [
      { key: 'all', label: '全部' },
      { key: 'in_progress', label: '进行中' },
      { key: 'completed', label: '已出单' },
      { key: 'cancelled', label: '已取消' }
    ],

    intentions: [],
    loading: true,
    refreshing: false,

    /* 统计数据 */
    stats: {
      total: 0,
      in_progress: 0,
      completed: 0,
      cancelled: 0
    }
  },

  onLoad() {
    if (!this.checkRole()) return
    this.loadUserInfo()
    this._openid = wx.getStorageSync('openid') || ''
    this.startWatching()
  },

  /* 角色守卫：只允许教员端 */
  checkRole() {
    const role = wx.getStorageSync('userRole')
    if (!role || role === 'agency') {
      wx.switchTab({ url: '/pages/publish/publish' })
      return false
    }
    return true
  },

  onShow() {
    if (!this._openid) {
      this._openid = wx.getStorageSync('openid') || ''
    }
    // 页面显示时重连监听（若之前 onHide 已关闭）
    if (!this._watcher) {
      this.startWatching()
    }
  },

  onHide() {
    this.stopWatching()
  },

  onUnload() {
    this.stopWatching()
  },

  /* ========== 用户信息 ========== */
  loadUserInfo() {
    const cached = wx.getStorageSync('userInfo') || {}
    this.setData({ userInfo: cached })
  },

  /* ========== 数据库实时监听 ========== */
  startWatching() {
    this.stopWatching()
    if (!this._openid) {
      this.setData({ loading: false })
      return
    }
    this.setData({ loading: true })

    this._watcher = db.collection('intentions')
      .where({ student_id: this._openid })
      .orderBy('created_at', 'desc')
      .limit(50)
      .watch({
        onChange: (snapshot) => {
          const docs = snapshot.docs || []
          /* 跳过空快照，避免覆盖已加载的数据 */
          if (docs.length === 0 && this.data.intentions.length > 0) return

          const intentions = docs.map(item => ({
            ...item,
            timeText: this.formatTime(item.created_at)
          }))

          const stats = {
            total: intentions.length,
            in_progress: intentions.filter(i => i.status === 'in_progress').length,
            completed: intentions.filter(i => i.status === 'completed').length,
            cancelled: intentions.filter(i => i.status === 'cancelled').length
          }

          this.setData({ intentions, stats, loading: false, refreshing: false })
        },
        onError: (err) => {
          console.error('实时监听意向失败：', err)
          this.setData({ loading: false, refreshing: false })
        }
      })
  },

  stopWatching() {
    if (this._watcher) {
      this._watcher.close()
      this._watcher = null
    }
  },

  /* ========== 分段切换 ========== */
  onTabSwitch(e) {
    const key = e.currentTarget.dataset.key
    this.setData({ activeTab: key })
  },

  /* ========== 下拉刷新（重建监听获取最新数据） ========== */
  onRefresh() {
    this.setData({ refreshing: true })
    this.startWatching()
  },

  /* ========== 筛选后的列表 ========== */
  get filteredIntentions() {
    const { intentions, activeTab } = this.data
    if (activeTab === 'all') return intentions
    return intentions.filter(i => i.status === activeTab)
  },

  /* ========== 状态映射 ========== */
  getStatusInfo(status) {
    const map = {
      in_progress: { label: '进行中', cls: 'status-in-progress', desc: '中介已收到你的接单意向，请等待联系' },
      completed: { label: '已出单', cls: 'status-completed', desc: '恭喜匹配成功！' },
      cancelled: { label: '已取消', cls: 'status-cancelled', desc: '该订单已取消' }
    }
    return map[status] || { label: '进行中', cls: 'status-in-progress', desc: '等待中介处理' }
  },

  /* ========== 操作按钮 ========== */
  onContactAgent(e) {
    const item = e.currentTarget.dataset.item
    wx.showModal({
      title: '联系中介',
      content: '联系方式功能开发中，届时将提供中介的企业微信或手机号',
      showCancel: false,
      confirmText: '知道了'
    })
  },

  onViewOrder(e) {
    const item = e.currentTarget.dataset.item
    wx.showModal({
      title: '订单详情',
      content: `订单ID：${item.order_id}\n状态：${this.getStatusInfo(item.status).label}\n\n完整详情页开发中`,
      showCancel: false,
      confirmText: '知道了'
    })
  },

  /* ========== 工具 ========== */
  formatTime(date) {
    if (!date) return ''
    const d = new Date(date)
    const now = Date.now()
    const diff = now - d.getTime()
    const day = Math.floor(diff / 86400000)

    if (day < 1) return '今天'
    if (day < 2) return '昨天'
    if (day < 7) return `${day}天前`
    return `${d.getMonth() + 1}/${d.getDate()}`
  },

  /* 供 WXML 使用的筛选列表 */
  getFilteredList() {
    return this.filteredIntentions
  }
})
