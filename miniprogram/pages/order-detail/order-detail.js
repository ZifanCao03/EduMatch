const db = wx.cloud.database()
const _ = db.command

Page({
  data: {
    /* 加载 & 订单数据 */
    loading: true,
    order: {},
    timeText: '',
    applicantCount: 0,

    /* 导航栏 */
    statusBarHeight: 0,

    /* 收藏 */
    isFavorited: false,
    favoriteId: '',

    /* 匹配分析 */
    matchScore: 0,
    matchItems: [],

    /* 报名弹窗 */
    showApplyModal: false,
    selfIntro: '',
    applying: false
  },

  /* ================================================================
     onLoad — 入口
     ================================================================ */
  onLoad(options) {
    // 获取状态栏高度用于自定义导航栏
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })

    // 订单 ID 校验
    if (!options.id) {
      wx.showToast({ title: '订单不存在', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1500)
      return
    }

    this._orderId = options.id
    this._openid = wx.getStorageSync('openid') || ''

    this.loadOrder()
    this.checkFavorite()
  },

  /* ================================================================
     加载订单详情
     ================================================================ */
  loadOrder() {
    this.setData({ loading: true })

    db.collection('orders')
      .doc(this._orderId)
      .get()
      .then(res => {
        const order = res.data
        if (!order) {
          wx.showToast({ title: '订单已删除', icon: 'none' })
          setTimeout(() => wx.navigateBack(), 1500)
          return
        }

        // 查询报名人数
        this.loadApplicantCount()

        // 格式化时间 & 进行匹配分析
        const timeText = this.formatTime(order.createTime)
        this.setData({
          order,
          timeText,
          loading: false
        })

        // 异步计算匹配度（需要拉取用户档案）
        this.computeMatch(order)
      })
      .catch(err => {
        console.error('加载订单详情失败：', err)
        wx.showToast({ title: '加载失败', icon: 'none' })
        this.setData({ loading: false })
      })
  },

  /* 加载该订单的报名人数 */
  loadApplicantCount() {
    db.collection('intentions')
      .where({ order_id: this._orderId })
      .count()
      .then(res => {
        this.setData({ applicantCount: res.total || 0 })
      })
      .catch(() => {})
  },

  /* ================================================================
     匹配分析：基于教师档案与订单要求对比
     ================================================================ */
  computeMatch(order) {
    const userInfo = wx.getStorageSync('userInfo') || {}
    const teachingList = userInfo.teachingList || userInfo.teaching_list || []
    const commuteMinutes = userInfo.commute_minutes || 0

    // 用户教授的所有科目
    const userSubjects = []
    teachingList.forEach(t => {
      if (t.subjects && t.subjects.length) {
        t.subjects.forEach(s => userSubjects.push(s))
      }
    })

    // 用户覆盖的所有年级
    const userGrades = teachingList.map(t => t.grade).filter(Boolean)

    // 用户期望时薪范围
    const userRates = teachingList
      .map(t => Number(t.hourlyRate))
      .filter(r => r > 0)
    const userRateMin = userRates.length ? Math.min(...userRates) : 0
    const userRateMax = userRates.length ? Math.max(...userRates) : 0

    const orderSubject = order.subject || (order.subjects && order.subjects[0]) || ''
    const orderGrade = order.grade || ''
    const orderPriceMin = Number(order.price_min) || 0
    const orderPriceMax = Number(order.price_max) || 0

    const items = []

    // 1. 科目匹配
    const subjectMatch = userSubjects.some(s =>
      orderSubject.includes(s) || s.includes(orderSubject)
    )
    items.push({
      label: '科目匹配',
      status: subjectMatch ? 'pass' : 'fail',
      result: subjectMatch ? '匹配' : '不匹配'
    })

    // 2. 通勤时间
    let commuteStatus = 'warn'
    let commuteResult = '未知'
    if (commuteMinutes > 0) {
      if (commuteMinutes <= 30) {
        commuteStatus = 'pass'
        commuteResult = `${commuteMinutes} 分钟`
      } else if (commuteMinutes <= 60) {
        commuteStatus = 'warn'
        commuteResult = `${commuteMinutes} 分钟`
      } else {
        commuteStatus = 'fail'
        commuteResult = `${commuteMinutes} 分钟`
      }
    } else {
      commuteResult = '未填写'
    }
    items.push({
      label: '通勤时间',
      status: commuteStatus,
      result: commuteResult
    })

    // 3. 薪资匹配
    let salaryStatus = 'warn'
    let salaryResult = '信息不足'
    if (userRateMin > 0 && orderPriceMax > 0) {
      // 用户期望在订单范围内或与订单有交集即为通过
      if (userRateMin <= orderPriceMax && userRateMax >= orderPriceMin) {
        salaryStatus = 'pass'
        salaryResult = '薪资符合'
      } else if (userRateMin > orderPriceMax) {
        salaryStatus = 'fail'
        salaryResult = '低于期望'
      } else if (userRateMax < orderPriceMin) {
        salaryStatus = 'warn'
        salaryResult = '可协商'
      } else {
        salaryStatus = 'warn'
        salaryResult = '待确认'
      }
    }
    items.push({
      label: '薪资匹配',
      status: salaryStatus,
      result: salaryResult
    })

    // 4. 时间匹配（根据频率/时长，默认通过，若有冲突则 warn）
    let timeStatus = 'pass'
    let timeResult = '匹配'
    const orderFreq = order.frequency || ''
    const orderDur = order.duration || ''
    if (!orderFreq && !orderDur) {
      timeStatus = 'warn'
      timeResult = '未说明'
    }
    items.push({
      label: '时间匹配',
      status: timeStatus,
      result: timeResult
    })

    // 5. 性别要求
    let genderStatus = 'pass'
    let genderResult = '不限'
    if (order.gender) {
      const userGender = userInfo.gender || ''
      if (!userGender) {
        genderStatus = 'warn'
        genderResult = `要求${order.gender}`
      } else if (userGender === order.gender) {
        genderStatus = 'pass'
        genderResult = '符合'
      } else {
        genderStatus = 'fail'
        genderResult = `要求${order.gender}`
      }
    }
    items.push({
      label: '性别要求',
      status: genderStatus,
      result: genderResult
    })

    // 计算匹配分：pass=20分，warn=10分，fail=0分
    const total = items.length * 20
    let score = 0
    items.forEach(item => {
      if (item.status === 'pass') score += 20
      else if (item.status === 'warn') score += 10
    })
    const matchScore = total > 0 ? Math.round((score / total) * 100) : 0

    this.setData({ matchItems: items, matchScore })
  },

  /* ================================================================
     检查收藏状态
     ================================================================ */
  checkFavorite() {
    if (!this._openid) return

    db.collection('favorites')
      .where({
        user_id: this._openid,
        order_id: this._orderId
      })
      .limit(1)
      .get()
      .then(res => {
        if (res.data && res.data.length > 0) {
          this.setData({
            isFavorited: true,
            favoriteId: res.data[0]._id
          })
        }
      })
      .catch(() => {})
  },

  /* ================================================================
     收藏 / 取消收藏
     ================================================================ */
  onToggleFavorite() {
    const { isFavorited, favoriteId } = this.data

    if (!this._openid) {
      wx.showToast({ title: '请先登录', icon: 'none' })
      return
    }

    if (isFavorited) {
      if (!favoriteId) return
      db.collection('favorites').doc(favoriteId).remove()
        .then(() => {
          this.setData({ isFavorited: false, favoriteId: '' })
          wx.showToast({ title: '已取消收藏', icon: 'success' })
        })
        .catch(err => {
          console.error('取消收藏失败：', err)
          wx.showToast({ title: '操作失败', icon: 'none' })
        })
    } else {
      db.collection('favorites').add({
        data: {
          user_id: this._openid,
          order_id: this._orderId,
          created_at: new Date()
        }
      }).then(res => {
        this.setData({
          isFavorited: true,
          favoriteId: res._id
        })
        wx.showToast({ title: '已收藏', icon: 'success' })
      }).catch(err => {
        console.error('收藏失败：', err)
        wx.showToast({ title: '操作失败', icon: 'none' })
      })
    }
  },

  /* ================================================================
     返回
     ================================================================ */
  onBack() {
    wx.navigateBack({ delta: 1 })
  },

  /* ================================================================
     页面级分享配置（由导航栏 open-type="share" 按钮触发）
     ================================================================ */
  onShareAppMessage() {
    const { order } = this.data
    const subject = order.subject || (order.subjects && order.subjects[0]) || '家教'
    const grade = order.grade || ''
    return {
      title: `${subject}${grade ? ' · ' + grade : ''} ¥${order.price_min}~${order.price_max}/小时`,
      path: `/pages/order-detail/order-detail?id=${this._orderId}`,
      imageUrl: ''
    }
  },

  /* ================================================================
     直接接单（调用 order_take 云函数，原子操作）
     ================================================================ */
  onTakeOrder() {
    const { order } = this.data
    if (order.status !== 'recruiting') {
      wx.showToast({ title: '该订单已不可接', icon: 'none' })
      return
    }

    const userInfo = wx.getStorageSync('userInfo') || {}
    const teacherName = userInfo.nickname || userInfo.nickName || ''

    wx.showModal({
      title: '确认接单',
      content: '接单后将立即进入授课状态，确认接单？',
      confirmText: '确认接单',
      confirmColor: '#4f46e5',
      success: (res) => {
        if (!res.confirm) return
        wx.showLoading({ title: '接单中...', mask: true })

        wx.cloud.callFunction({
          name: 'order_take',
          data: {
            orderId: this._orderId,
            teacherId: this._openid,
            teacherName
          }
        }).then(result => {
          wx.hideLoading()
          if (result.result.code === 0) {
            wx.showToast({ title: '接单成功！', icon: 'success', duration: 2000 })
            /* 刷新订单详情 */
            setTimeout(() => { this.loadOrder() }, 1500)
          } else if (result.result.code === 1002) {
            wx.showModal({
              title: '接单失败',
              content: '该订单已被其他教员抢先接单',
              showCancel: false,
              confirmText: '知道了'
            })
          } else {
            wx.showToast({ title: result.result.message || '接单失败', icon: 'none' })
          }
        }).catch(err => {
          wx.hideLoading()
          console.error('接单失败：', err)
          wx.showToast({ title: '网络异常，请重试', icon: 'none' })
        })
      }
    })
  },

  /* ================================================================
     报名弹窗
     ================================================================ */
  onShowApply() {
    if (this.data.order.status !== 'recruiting') {
      wx.showToast({ title: '该订单已停止招募', icon: 'none' })
      return
    }
    this.setData({
      showApplyModal: true,
      selfIntro: ''
    })
  },

  onHideApply() {
    this.setData({ showApplyModal: false })
  },

  onSelfIntroInput(e) {
    this.setData({ selfIntro: e.detail.value })
  },

  /* 确认报名 */
  onConfirmApply() {
    const { selfIntro, applying, order } = this.data
    if (applying) return
    if (!selfIntro.trim()) {
      wx.showToast({ title: '请填写自我介绍', icon: 'none' })
      return
    }

    this.setData({ applying: true })
    wx.showLoading({ title: '报名中...', mask: true })

    const userInfo = wx.getStorageSync('userInfo') || {}
    const studentName = userInfo.nickname || userInfo.nickName || '教师'
    const studentPhone = userInfo.phone || ''
    const orderSubject = order.subject || (order.subjects && order.subjects[0]) || ''

    db.collection('intentions').add({
      data: {
        order_id: this._orderId,
        order_subject: orderSubject,
        order_grade: order.grade || '',
        student_id: this._openid,
        student_name: studentName,
        student_phone: studentPhone,
        subject: orderSubject,
        grade: order.grade || '',
        status: 'pending',
        remark: selfIntro.trim(),
        intro: selfIntro.trim(),
        match_score: this.data.matchScore,
        created_at: new Date()
      }
    }).then(() => {
      wx.hideLoading()
      wx.showToast({ title: '报名成功', icon: 'success', duration: 2000 })

      this.setData({
        showApplyModal: false,
        selfIntro: '',
        applying: false
      })

      // 刷新报名人数
      setTimeout(() => {
        this.loadApplicantCount()
      }, 500)
    }).catch(err => {
      wx.hideLoading()
      this.setData({ applying: false })
      console.error('报名失败：', err)
      wx.showToast({ title: '报名失败，请重试', icon: 'none' })
    })
  },

  /* ================================================================
     时间格式化
     ================================================================ */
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
    return `${d.getMonth() + 1}月${d.getDate()}日`
  }
})
