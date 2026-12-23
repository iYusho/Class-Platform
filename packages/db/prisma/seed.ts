import { prisma } from "../src/index.js";

async function main() {
  const admin = await prisma.user.upsert({
    where: { personId: "11111111-1111-4111-8111-111111111111" },
    update: {},
    create: {
      personId: "11111111-1111-4111-8111-111111111111",
      name: "平台管理员",
      email: "admin@itouc.cn",
      oucId: "T0001",
      oucUserType: "教工",
      personTypes: ["member"],
      role: "ADMIN"
    }
  });

  const instructor = await prisma.user.upsert({
    where: { personId: "22222222-2222-4222-8222-222222222222" },
    update: {},
    create: {
      personId: "22222222-2222-4222-8222-222222222222",
      name: "陈讲师",
      email: "instructor@itouc.cn",
      oucId: "T1024",
      oucUserType: "教工",
      personTypes: ["member"],
      role: "INSTRUCTOR"
    }
  });

  const student = await prisma.user.upsert({
    where: { personId: "33333333-3333-4333-8333-333333333333" },
    update: {},
    create: {
      personId: "33333333-3333-4333-8333-333333333333",
      name: "林同学",
      email: "student@itouc.cn",
      oucId: "23020001001",
      oucUserType: "学生",
      personTypes: ["member"],
      role: "STUDENT"
    }
  });

  const existingCourse = await prisma.course.findUnique({
    where: { slug: "hls-video-streaming-fundamentals" }
  });

  if (!existingCourse) {
    const course = await prisma.course.create({
      data: {
        instructorId: instructor.id,
        title: "现代 Web 视频架构与 HLS 自适应流媒体实战",
        slug: "hls-video-streaming-fundamentals",
        summary: "从 FFmpeg 转码切片到 hls.js 自适应码率播放器、断点续播与高并发分发。",
        description:
          "本课程系统讲解在线教育平台核心视频链路：FFprobe 探测、多码率 GOP 对齐转码、HLS m3u8/ts 切片分发、hls.js ABR 切换与学习进度防刷校验。",
        category: "后端与流媒体",
        level: "INTERMEDIATE",
        status: "PUBLISHED",
        lessonCount: 3,
        totalDuration: 360,
        enrollmentCount: 1,
        ratingAvg: 5,
        reviewCount: 1
      }
    });

    const ch1 = await prisma.chapter.create({
      data: {
        courseId: course.id,
        title: "第 1 章：HLS 协议与转码基础",
        sortOrder: 0
      }
    });

    const ch2 = await prisma.chapter.create({
      data: {
        courseId: course.id,
        title: "第 2 章：播放器与进度记忆实战",
        sortOrder: 1
      }
    });

    const l1 = await prisma.lesson.create({
      data: {
        courseId: course.id,
        chapterId: ch1.id,
        title: "1.1 课程导学与网课平台架构全景",
        description: "了解 HLS 自适应码率与传统 MP4 播放的差异（支持免费试看）。",
        sortOrder: 0,
        durationSec: 120,
        isFreePreview: true
      }
    });

    await prisma.lesson.create({
      data: {
        courseId: course.id,
        chapterId: ch1.id,
        title: "1.2 FFmpeg 多码率关键帧对齐切片实战",
        description: "掌握 master.m3u8 与多档位分辨率转码配置。",
        sortOrder: 1,
        durationSec: 120,
        isFreePreview: false
      }
    });

    await prisma.lesson.create({
      data: {
        courseId: course.id,
        chapterId: ch2.id,
        title: "2.1 hls.js 播放器集成与断点续播",
        description: "实现清晰度切换、倍速播放与 sendBeacon 进度兜底。",
        sortOrder: 0,
        durationSec: 120,
        isFreePreview: false
      }
    });

    await prisma.enrollment.create({
      data: {
        userId: student.id,
        courseId: course.id,
        progressPct: 33,
        lastLessonId: l1.id,
        lastStudiedAt: new Date()
      }
    });

    await prisma.note.create({
      data: {
        userId: student.id,
        courseId: course.id,
        lessonId: l1.id,
        timestampSec: 32,
        content: "GOP 对齐能保证 ABR 切换清晰度时不花屏。",
        isPublic: true
      }
    });

    const q1 = await prisma.question.create({
      data: {
        userId: student.id,
        courseId: course.id,
        lessonId: l1.id,
        title: "Safari 浏览器也需要加载 hls.js 吗？",
        content: "在 iOS Safari 下 MSE 支持有限，播放 HLS 怎么兼容？",
        timestampSec: 45,
        isResolved: true
      }
    });

    await prisma.answer.create({
      data: {
        questionId: q1.id,
        userId: instructor.id,
        content: "Safari 原生支持 application/vnd.apple.mpegurl，检测 video.canPlayType 后直接赋值 src 即可。",
        isAccepted: true
      }
    });

    await prisma.courseReview.create({
      data: {
        userId: student.id,
        courseId: course.id,
        rating: 5,
        comment: "架构清晰，非常适合用来实战搭建在线课程平台！"
      }
    });
  }

  console.log("Seed completed:", { adminId: admin.id, instructorId: instructor.id, studentId: student.id });
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
