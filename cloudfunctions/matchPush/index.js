const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

/**
 * 匹配推送云函数
 * 在订单发布后调用，查找匹配的学生并推送订阅消息
 */
exports.main = async (event) => {
  const {
    orderId,
    subject,
    grade,
    address,
    latitude,
    longitude,
    price_min,
    price_max
  } = event

  if (!orderId) {
    return { code: -1, msg: '缺少订单ID' }
  }

  try {
    // 1. 查找匹配的学生
    // 条件：角色为学生、科目匹配、年级匹配
    const matchConditions = {}

    if (subject) {
      matchConditions['subjects'] = _.in([subject])
    }

    // 查询学生集合
    const studentsRes = await db.collection('students')
      .where({
        role: 'student',
        ...matchConditions
      })
      .limit(50)
      .get()

    const students = studentsRes.data || []

    // 2. 按距离筛选（如果订单有坐标）
    let matchedStudents = students
    if (latitude && longitude && students.length > 0) {
      matchedStudents = students.filter(s => {
        if (!s.latitude || !s.longitude) return true // 学生未设位置则保留
        const dist = getDistance(latitude, longitude, s.latitude, s.longitude)
        s._distance = dist
        return dist <= (s.max_distance || 10) // 默认 10km 范围
      }).sort((a, b) => (a._distance || 999) - (b._distance || 999))
    }

    // 3. 写入匹配记录
    const matchRecords = matchedStudents.map(s => ({
      order_id: orderId,
      student_id: s._openid || '',
      student_name: s.nickName || '',
      subject: subject,
      grade: grade,
      status: 'recruiting', // 待学生查看
      distance: s._distance || null,
      created_at: new Date()
    }))

    if (matchRecords.length > 0) {
      // 批量写入匹配表
      const batchInsert = matchRecords.map(record =>
        db.collection('matches').add({ data: record })
      )
      await Promise.all(batchInsert)
    }

    // 4. 发送订阅消息推送（预留模板消息ID）
    // TODO: 在微信公众平台申请订阅消息模板后，替换 TEMPLATE_ID
    const TEMPLATE_ID = '' // 订阅消息模板ID

    if (TEMPLATE_ID && matchedStudents.length > 0) {
      const pushTasks = matchedStudents.slice(0, 20).map(student => {
        return cloud.openapi.subscribeMessage.send({
          touser: student._openid,
          templateId: TEMPLATE_ID,
          data: {
            thing1: { value: subject || '家教订单' },
            thing2: { value: grade || '未指定' },
            thing3: { value: address || '查看详情' },
            amount4: { value: `${price_min || 0}-${price_max || 0}元/小时` }
          },
          page: `/pages/hall/hall?orderId=${orderId}`
        }).catch(err => {
          // 推送失败不阻塞流程（用户可能未授权订阅）
          console.log('推送失败（用户可能未授权）:', student._openid, err.errMsg)
        })
      })

      await Promise.all(pushTasks)
    }

    return {
      code: 0,
      msg: 'ok',
      matchedCount: matchedStudents.length,
      pushedCount: TEMPLATE_ID ? Math.min(matchedStudents.length, 20) : 0
    }
  } catch (err) {
    console.error('匹配推送失败：', err)
    return {
      code: -1,
      msg: err.errMsg || '匹配推送失败',
      matchedCount: 0,
      pushedCount: 0
    }
  }
}

/**
 * 计算两点间距离（Haversine公式，单位km）
 */
function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

function toRad(deg) {
  return deg * Math.PI / 180
}
