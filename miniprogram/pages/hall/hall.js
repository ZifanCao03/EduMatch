const db = wx.cloud.database()
const _ = db.command

Page({
  data: {
    userInfo: {},
    orders: [],
    loading: true,
    refreshing: false,

    /* 筛选 */
    activeFilter: '',
    subjectOptions: ['全部', '数学', '物理', '化学', '英语', '语文', '生物', '历史', '地理', '政治'],
    gradeOptions: ['全部', '小学', '初一', '初二', '初三', '高一', '高二', '高三'],
    sortOptions: ['最新发布', '距离最近', '价格最高'],
    sortIndex: 0
  },

  onLoad() {
    if (!this.checkRole()) return
    this.loadUserInfo()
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

  /* ========== 用户信息 ========== */
  loadUserInfo() {
    const cached = wx.getStorageSync('userInfo') || {}
    this.setData({ userInfo: cached })
  },

  /* ========== 数据库实时监听 ========== */
  startWatching() {
    this.stopWatching()
    this.setData({ loading: true })

    /* 诊断查询：验证数据可访问性 */
    db.collection('orders')
      .where({ status: 'recruiting' })
      .orderBy('createTime', 'desc')
      .limit(50)
      .get()
      .then(diagRes => {
        console.log('[hall] 诊断查询成功，订单数：', (diagRes.data || []).length)
      })
      .catch(diagErr => {
        console.error('[hall] 诊断查询失败（可能是权限问题）：', diagErr)
        wx.showToast({
          title: '数据加载失败，请检查数据库权限',
          icon: 'none',
          duration: 4000
        })
      })

    this._watcher = db.collection('orders')
      .where({ status: 'recruiting' })
      .orderBy('createTime', 'desc')
      .limit(50)
      .watch({
        onChange: (snapshot) => {
          const docs = snapshot.docs || []
          console.log('[hall] watcher onChange, docs:', docs.length)
          /* 跳过空快照，避免覆盖已加载的数据 */
          if (docs.length === 0 && this._allOrders && this._allOrders.length > 0) return

          this._allOrders = docs.map(item => {
            const subjects = Array.isArray(item.subjects) && item.subjects.length
              ? item.subjects
              : (item.subject ? [item.subject] : [])
            const gradeCls = this.getGradeBadgeClass(item.grade)
            const subjectBadges = subjects.map((s, i) => ({
              name: s,
              cls: 'sbj-' + (i % 6)
            }))
            return {
              ...item,
              timeAgo: this.formatTimeAgo(item.createTime),
              subjectBadges,
              gradeClass: gradeCls,
              subjectList: subjects
            }
          })
          this._applyFilter()
        },
        onError: (err) => {
          console.error('实时监听订单失败：', err)
          this.setData({ loading: false, refreshing: false })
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

  /* 客户端科目筛选 */
  _applyFilter() {
    const { activeFilter } = this.data
    let orders = this._allOrders || []
    if (activeFilter && activeFilter !== '全部') {
      orders = orders.filter(o => o.subjectList && o.subjectList.includes(activeFilter))
    }
    this.setData({ orders, loading: false, refreshing: false })
  },

  /* ========== 下拉刷新（重建监听获取最新数据） ========== */
  onRefresh() {
    this.setData({ refreshing: true })
    this.startWatching()
  },

  /* ========== 筛选（客户端过滤，不重建监听） ========== */
  onFilterTap(e) {
    const subject = e.currentTarget.dataset.subject
    this.setData({
      activeFilter: this.data.activeFilter === subject ? '' : subject
    })
    this._applyFilter()
  },

  onSortChange(e) {
    this.setData({ sortIndex: e.detail.value })
  },

  /* ========== 订单卡片点击 → 详情页 ========== */
  onOrderTap(e) {
    const order = e.currentTarget.dataset.order
    if (!order._id) return
    wx.navigateTo({
      url: `/pages/order-detail/order-detail?id=${order._id}`
    })
  },

  /* ========== 年级色标 class ========== */
  getGradeBadgeClass(grade) {
    if (!grade) return 'grade-default'
    if (grade.includes('小学') || grade.includes('小')) return 'grade-primary'
    if (grade.includes('初')) return 'grade-junior'
    if (grade.includes('高')) return 'grade-senior'
    if (grade.includes('大学') || grade.includes('大')) return 'grade-college'
    return 'grade-default'
  },

  /* ========== 工具函数 ========== */
  formatTimeAgo(date) {
    if (!date) return ''
    const now = Date.now()
    const d = new Date(date).getTime()
    const diff = now - d
    const min = Math.floor(diff / 60000)
    const hour = Math.floor(diff / 3600000)
    const day = Math.floor(diff / 86400000)

    if (min < 1) return '刚刚'
    if (min < 60) return `${min}分钟前`
    if (hour < 24) return `${hour}小时前`
    if (day < 30) return `${day}天前`
    return new Date(date).toLocaleDateString()
  }
})
