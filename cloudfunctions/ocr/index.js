const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

/**
 * OCR 云函数
 * 接收 base64 图片，调用腾讯云 OCR API 识别文字
 * 返回识别到的文本内容
 */
exports.main = async (event) => {
  const { imageBase64 } = event

  if (!imageBase64) {
    return { code: -1, msg: '缺少图片数据', text: '' }
  }

  try {
    // 调用腾讯云 OCR · 通用印刷体识别
    const result = await cloud.openapi.ocr.printedText({
      type: 'photo',
      imgUrl: `data:image/jpeg;base64,${imageBase64}`
    })

    // 提取所有识别到的文字
    const items = result.items || []
    const text = items.map(item => item.text).join('\n')

    return {
      code: 0,
      msg: 'ok',
      text: text,
      items: items
    }
  } catch (err) {
    console.error('OCR 识别失败：', err)

    var errMsg = err.errMsg || err.message || 'OCR 服务调用失败'

    // 常见错误：权限未开通
    if (errMsg.indexOf('not authorized') !== -1 || errMsg.indexOf('permission') !== -1 || errMsg.indexOf('api is not enabled') !== -1) {
      errMsg = 'OCR接口未开通，请在云开发控制台 → 设置 → API权限中开通「通用印刷体识别」'
    }

    return {
      code: -1,
      msg: errMsg,
      text: ''
    }
  }
}
