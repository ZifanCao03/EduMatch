const db = wx.cloud.database()
const _ = db.command

Page({
  data: {
    /* 标签栏 */
    tabs: [
      { key: 'all', label: '全部', count: 0 },
      { key: 'applied', label: '报名中', count: 0 },
      { key: 'trial', label: '试讲', count: 0 },
      { key: 'active', label: '进行中', count: 0 },
      { key: 'completed', label: '已完成', count: 0 }
    ],
    currentTab: 'all',

    /* 订单 */
    allOrders: [],
    filteredOrders: [],
    loading: true,
    refreshing: false
  },

  /* ========== 生命周期 ========== */
  onLoad() {
    this._openid = wx.getStorageSync('openid') || ''
    if (!this._openid) {
      wx.showToast({ title: '请先登录', icon: 'none' })
      return
    }
    this.loadOrders()
  },

  onShow() {
    // 每次显示时刷新数据
    if (this._openid) {
      this.loadOrders()
    }
  },

  /* ========== 加载订单 ========== */
  loadOrders() {
    this.setData({ loading: true })

    // 1. 查询当前用户的所有意向记录
    db.collection('intentions')
      .where({
        student_id: this._openid,
        status: _.in(['applied', 'invited', 'trial', 'active', 'completed'])
      })
      .orderBy('created_at', 'desc')
      .limit(50)
      .get()
      .then(res => {
        const intentions = res.data || []
        if (intentions.length === 0) {
          this.setData({ allOrders: [], filteredOrders: [], loading: false })
          this._updateTabCounts([])
          return
        }

        // 2. 提取所有 order_id
        const orderIds = [...new Set(intentions.map(item => item.order_id).filter(Boolean))]

        if (orderIds.length === 0) {
          this.setData({ allOrders: [], filteredOrders: [], loading: false })
          this._updateTabCounts([])
          return
        }

        // 3. 批量查询关联的订单
        db.collection('orders')
          .where({ _id: _.in(orderIds) })
          .get()
          .then(orderRes => {
            const orders = orderRes.data || []
            // 建立 order_id → order 的映射
            const orderMap = {}
            orders.forEach(o => { orderMap[o._id] = o })

            // 4. 合并 intentions + orders
            const merged = intentions.map(intent => {
              const order = orderMap[intent.order_id] || {}
              const subject = Array.isArray(order.subjects) && order.subjects.length
                ? order.subjects[0]
                : (order.subject || order.order_subject || '未命名')
              const priceMin = order.price_min || order.price_min || 0
              const priceMax = order.price_max || order.price_max || 0
              const priceText = priceMin && priceMax
                ? `${priceMin}~${priceMax}`
                : (priceMin || priceMax || '面议')

              return {
                ...intent,
                _id: intent._id,              // intention id (主键)
                order_id: intent.order_id,
                intentionStatus: intent.status,
                statusLabel: this._getStatusLabel(intent.status),
                // 订单信息
                orderNumber: order.orderNumber || order._id || '',
                subjectText: subject,
                subjectShort: this._getSubjectShort(subject),
                subjectColor: this._getSubjectColor(subject),
                grade: order.grade || intent.order_grade || '',
                priceText,
                priceMin,
                priceMax,
                address: order.address_detail || order.address || '',
                frequency: order.frequency || '',
                duration: order.duration || '',
                remark: order.remark || '',
                publisher_id: order.publisher_id || order.publisher_id || '',
                timeText: this._formatTime(intent.created_at),
                // 原始订单完整信息
                order: order
              }
            })

            this.setData({ allOrders: merged, loading: false })
            this._updateTabCounts(merged)
            this._applyFilter()
          })
          .catch(err => {
            console.error('加载关联订单失败：', err)
            this.setData({ loading: false })
            wx.showToast({ title: '加载失败', icon: 'none' })
          })
      })
      .catch(err => {
        console.error('加载意向记录失败：', err)
        this.setData({ loading: false })
        wx.showToast({ title: '加载失败', icon: 'none' })
      })
  },

  /* ========== 更新标签计数 ========== */
  _updateTabCounts(orders) {
    const counts = {
      all: orders.length,
      applied: 0,
      trial: 0,
      active: 0,
      completed: 0
    }
    orders.forEach(o => {
      const s = o.intentionStatus
      // 报名中 标签包含 applied 和 invited
      if (s === 'applied' || s === 'invited') {
        counts.applied++
      } else if (counts.hasOwnProperty(s)) {
        counts[s]++
      }
    })
    const tabs = this.data.tabs.map(t => ({
      ...t,
      count: counts[t.key] || 0
    }))
    this.setData({ tabs })
  },

  /* ========== 筛选 ========== */
  _applyFilter() {
    const { currentTab, allOrders } = this.data
    let filtered
    if (currentTab === 'all') {
      filtered = allOrders
    } else if (currentTab === 'applied') {
      // 报名中标签：包含 applied 和 invited
      filtered = allOrders.filter(o => o.intentionStatus === 'applied' || o.intentionStatus === 'invited')
    } else {
      filtered = allOrders.filter(o => o.intentionStatus === currentTab)
    }
    this.setData({ filteredOrders: filtered })
  },

  /* ========== 标签切换 ========== */
  onTabChange(e) {
    const key = e.currentTarget.dataset.key
    if (key === this.data.currentTab) return
    this.setData({ currentTab: key })
    this._applyFilter()
  },

  /* ========== 下拉刷新 ========== */
  onRefresh() {
    this.setData({ refreshing: true })
    this.loadOrders()
    // 模拟一小段延迟后关闭刷新动画
    setTimeout(() => {
      this.setData({ refreshing: false })
    }, 1000)
  },

  /* ========== 操作按钮 ========== */

  /** 取消报名 */
  onCancelApply(e) {
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '取消报名',
      content: '确定要取消该订单的报名吗？取消后无法恢复。',
      confirmText: '确定取消',
      confirmColor: '#E65100',
      success: (res) => {
        if (!res.confirm) return
        wx.showLoading({ title: '处理中...', mask: true })
        db.collection('intentions').doc(id).update({
          data: {
            status: 'cancelled',
            updated_at: new Date()
          }
        }).then(() => {
          wx.hideLoading()
          wx.showToast({ title: '已取消报名', icon: 'success' })
          this.loadOrders()
        }).catch(err => {
          wx.hideLoading()
          console.error('取消报名失败：', err)
          wx.showToast({ title: '操作失败', icon: 'none' })
        })
      }
    })
  },

  /** 查看详情 */
  onViewDetail(e) {
    const orderId = e.currentTarget.dataset.id
    wx.navigateTo({
      url: `/pages/order-detail/order-detail?id=${orderId}`
    })
  },

  /** 拒绝邀请 */
  onReject(e) {
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '拒绝邀请',
      content: '确定要拒绝该邀请吗？',
      confirmText: '确定拒绝',
      confirmColor: '#7B1FA2',
      success: (res) => {
        if (!res.confirm) return
        wx.showLoading({ title: '处理中...', mask: true })
        db.collection('intentions').doc(id).update({
          data: {
            status: 'rejected',
            updated_at: new Date()
          }
        }).then(() => {
          wx.hideLoading()
          wx.showToast({ title: '已拒绝邀请', icon: 'success' })
          this.loadOrders()
        }).catch(err => {
          wx.hideLoading()
          console.error('拒绝邀请失败：', err)
          wx.showToast({ title: '操作失败', icon: 'none' })
        })
      }
    })
  },

  /** 接受邀请 */
  onAcceptInvite(e) {
    const id = e.currentTarget.dataset.id
    const order = e.currentTarget.dataset.order
    wx.showModal({
      title: '接受邀请',
      content: '接受邀请后将进入试讲阶段，确认接受？',
      confirmText: '接受',
      success: (res) => {
        if (!res.confirm) return
        wx.showLoading({ title: '处理中...', mask: true })

        // 更新意向状态为 trial，同时更新订单状态
        const updates = [
          db.collection('intentions').doc(id).update({
            data: {
              status: 'trial',
              updated_at: new Date()
            }
          })
        ]
        // 同步更新订单状态
        if (order && order.order_id) {
          updates.push(
            db.collection('orders').doc(order.order_id).update({
              data: {
                status: 'trial',
                updated_at: new Date()
              }
            })
          )
        }

        Promise.all(updates).then(() => {
          wx.hideLoading()
          wx.showToast({ title: '已接受邀请，进入试讲', icon: 'success' })
          this.loadOrders()
        }).catch(err => {
          wx.hideLoading()
          console.error('接受邀请失败：', err)
          wx.showToast({ title: '操作失败', icon: 'none' })
        })
      }
    })
  },

  /** 查看试讲安排 */
  onViewArrange(e) {
    const id = e.currentTarget.dataset.id
    // 跳转到订单详情页查看具体安排
    const item = this.data.filteredOrders.find(o => o._id === id)
    if (item && item.order_id) {
      wx.navigateTo({
        url: `/pages/order-detail/order-detail?id=${item.order_id}`
      })
    } else {
      wx.showToast({ title: '暂无安排信息', icon: 'none' })
    }
  },

  /** 联系中介 */
  onContactAgency(e) {
    const order = e.currentTarget.dataset.order
    if (!order || !order.order_id) {
      wx.showToast({ title: '订单信息缺失', icon: 'none' })
      return
    }
    wx.setStorageSync('chatTarget', {
      orderId: order.order_id,
      orderNumber: order.orderNumber || '',
      subject: order.subjectText || '',
      grade: order.grade || '',
      publisherId: order.publisher_id || '',
      source: 'trial'
    })
    wx.navigateTo({ url: '/pages/chat/chat' })
  },

  /** 授课记录 */
  onTeachRecord(e) {
    const id = e.currentTarget.dataset.id
    const item = this.data.filteredOrders.find(o => o._id === id)
    if (item && item.order_id) {
      // 跳转到进度页（授课记录页面）
      wx.navigateTo({
        url: `/pages/progress/progress?orderId=${item.order_id}`
      })
    } else {
      wx.showToast({ title: '暂无授课记录', icon: 'none' })
    }
  },

  /** 联系家长 */
  onContactParent(e) {
    const order = e.currentTarget.dataset.order
    if (!order || !order.order_id) {
      wx.showToast({ title: '订单信息缺失', icon: 'none' })
      return
    }
    wx.setStorageSync('chatTarget', {
      orderId: order.order_id,
      orderNumber: order.orderNumber || '',
      subject: order.subjectText || '',
      grade: order.grade || '',
      publisherId: order.publisher_id || '',
      source: 'active'
    })
    wx.navigateTo({ url: '/pages/chat/chat' })
  },

  /** 评价 */
  onReview(e) {
    const id = e.currentTarget.dataset.id
    const item = this.data.filteredOrders.find(o => o._id === id)
    if (!item) {
      wx.showToast({ title: '订单不存在', icon: 'none' })
      return
    }
    // 弹出简易评价输入
    wx.showModal({
      title: '评价订单',
      content: '你想给该订单打几星？请在弹窗关闭后输入评价内容。',
      confirmText: '去评价',
      success: (res) => {
        if (res.confirm) {
          // 导航到评价页面（或使用订单详情页）
          if (item.order_id) {
            wx.navigateTo({
              url: `/pages/order-detail/order-detail?id=${item.order_id}&review=1`
            })
          }
        }
      }
    })
  },

  /* ========== 工具函数 ========== */

  /** 状态 → 中文标签 */
  _getStatusLabel(status) {
    const map = {
      applied: '报名中',
      invited: '被邀请',
      trial: '试讲中',
      active: '进行中',
      completed: '已出单',
      cancelled: '已取消',
      rejected: '已拒绝'
    }
    return map[status] || status
  },

  /** 科目 → 简短文字 */
  _getSubjectShort(subject) {
    if (!subject) return '科目'
    return subject.length > 2 ? subject.substring(0, 2) : subject
  },

  /** 科目 → 背景色 */
  _getSubjectColor(subject) {
    const map = {
      '数学': '#2E7D32',
      '物理': '#1565C0',
      '化学': '#E65100',
      '英语': '#7B1FA2',
      '语文': '#C62828',
      '生物': '#00695C',
      '历史': '#8D6E63',
      '地理': '#558B2F',
      '政治': '#D84315',
      '奥数': '#283593',
      '编程': '#37474F',
      '音乐': '#AD1457',
      '美术': '#E64A19',
      '体育': '#2E7D32'
    }
    return map[subject] || '#6366F1'
  },

  /** 时间格式化 */
  _formatTime(date) {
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
    return `${d.getMonth() + 1}月${d.getDate()}日`
  }
})
