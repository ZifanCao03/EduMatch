const db = wx.cloud.database()
const _ = db.command

Page({
  data: {
    /* 看板列定义 */
    columns: [
      { key: 'recruiting', label: '招募中', count: 0, color: '#FF9500', bg: '#FFF3E0', emptyText: '暂无招募中订单' },
      { key: 'in_progress', label: '进行中', count: 0, color: '#007AFF', bg: '#E3F2FD', emptyText: '暂无进行中订单' },
      { key: 'completed', label: '已完成', count: 0, color: '#34C759', bg: '#E8F5E9', emptyText: '暂无已完成订单' }
    ],

    /* 订单数据，按状态分组 */
    ordersMap: {
      recruiting: [],
      in_progress: [],
      completed: []
    },

    /* 统计数据 */
    stats: {
      total: 0,
      todayNew: 0
    },

    loading: true,
    refreshing: false,

    /* 详情弹窗 */
    showDetail: false,
    detailOrder: {},

    /* 状态筛选（用于弹窗操作） */
    currentColumn: ''
  },

  onLoad() {
    if (!this.checkRole()) return
    this.startWatching()
  },

  /* 角色守卫：只允许中介端 */
  checkRole() {
    const role = wx.getStorageSync('userRole')
    if (role === 'teacher') {
      wx.switchTab({ url: '/pages/hall/hall' })
      return false
    }
    return true
  },

  onShow() {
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

  /* ========== 数据库实时监听 ========== */
  startWatching() {
    this.stopWatching()
    this.setData({ loading: true })

    this._watcher = db.collection('orders')
      .orderBy('createTime', 'desc')
      .limit(100)
      .watch({
        onChange: (snapshot) => {
          const docs = snapshot.docs || []
          /* 跳过空快照，避免覆盖已加载的数据 */
          if (docs.length === 0 && this.data.stats.total > 0) return

          const orders = docs.map(item => ({
            ...item,
            timeText: this.formatTime(item.createTime)
          }))

          const ordersMap = {
            recruiting: orders.filter(o => o.status === 'recruiting'),
            in_progress: orders.filter(o => o.status === 'in_progress'),
            completed: orders.filter(o => o.status === 'completed')
          }

          const columns = this.data.columns.map(col => ({
            ...col,
            count: ordersMap[col.key].length
          }))

          const todayStart = new Date()
          todayStart.setHours(0, 0, 0, 0)
          const todayNew = orders.filter(o => new Date(o.createTime) >= todayStart).length

          this.setData({
            ordersMap,
            columns,
            stats: { total: orders.length, todayNew },
            loading: false,
            refreshing: false
          })
        },
        onError: (err) => {
          console.error('实时监听订单看板失败：', err)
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

  /* ========== 下拉刷新 ========== */
  onRefresh() {
    this.setData({ refreshing: true })
    this.startWatching()
  },

  /* ========== 打开订单详情 ========== */
  onOrderTap(e) {
    const { order, column } = e.currentTarget.dataset
    this.setData({
      showDetail: true,
      detailOrder: order,
      currentColumn: column
    })
  },

  /* ========== 关闭详情 ========== */
  onCloseDetail() {
    this.setData({
      showDetail: false,
      detailOrder: {},
      currentColumn: ''
    })
  },

  /* 阻止冒泡 */
  stopPropagation() {},

  /* ========== 详情弹窗-编辑订单 ========== */
  onEditFromSheet() {
    const { detailOrder } = this.data
    if (!detailOrder._id) return
    wx.navigateTo({
      url: `/pages/edit-order/edit-order?id=${detailOrder._id}`
    })
  },

  /* ========== 状态流转 ========== */
  onChangeStatus(e) {
    const newStatus = e.currentTarget.dataset.status
    const { detailOrder } = this.data

    const statusLabels = {
      recruiting: '招募中',
      in_progress: '进行中',
      completed: '已完成'
    }

    wx.showModal({
      title: '更新订单状态',
      content: `确认将「${detailOrder.subject} · ${detailOrder.grade}」标记为「${statusLabels[newStatus]}」吗？`,
      confirmText: '确认',
      success: (res) => {
        if (!res.confirm) return

        // 使用新状态值
        const dbStatus = newStatus

        db.collection('orders').doc(detailOrder._id).update({
          data: { status: dbStatus, updated_at: new Date() }
        }).then(() => {
          wx.showToast({ title: '状态已更新', icon: 'success' })
          this.onCloseDetail()
          // watch 监听自动刷新看板，无需手动 loadOrders
        }).catch(err => {
          console.error('更新状态失败：', err)
          wx.showToast({ title: '操作失败', icon: 'none' })
        })
      }
    })
  },

  /* ========== 删除订单 ========== */
  onDeleteOrder() {
    const { detailOrder } = this.data
    wx.showModal({
      title: '删除订单',
      content: `确定要删除「${detailOrder.subject} · ${detailOrder.grade}」吗？此操作不可撤销。`,
      confirmText: '删除',
      confirmColor: '#FF3B30',
      success: (res) => {
        if (!res.confirm) return

        db.collection('orders').doc(detailOrder._id).remove()
          .then(() => {
            wx.showToast({ title: '已删除', icon: 'success' })
            this.onCloseDetail()
            // watch 监听自动刷新看板，无需手动 loadOrders
          })
          .catch(err => {
            console.error('删除失败：', err)
            wx.showToast({ title: '删除失败', icon: 'none' })
          })
      }
    })
  },

  /* ========== 获取状态信息 ========== */
  getStatusLabel(status) {
    const map = {
      recruiting: '招募中',
      in_progress: '进行中',
      completed: '已完成',
      cancelled: '已取消'
    }
    return map[status] || '未知'
  },

  getStatusColor(status) {
    const map = {
      recruiting: '#FF9500',
      in_progress: '#007AFF',
      completed: '#34C759',
      cancelled: '#8E8E93'
    }
    return map[status] || '#8E8E93'
  },

  /* ========== 工具 ========== */
  formatTime(date) {
    if (!date) return ''
    const d = new Date(date)
    const now = Date.now()
    const diff = now - d.getTime()
    const min = Math.floor(diff / 60000)
    const hour = Math.floor(diff / 3600000)
    const day = Math.floor(diff / 86400000)

    if (min < 1) return '刚刚'
    if (min < 60) return `${min}分钟前`
    if (hour < 24) return `${hour}小时前`
    if (day < 30) return `${day}天前`
    return `${d.getMonth() + 1}/${d.getDate()}`
  }
})
