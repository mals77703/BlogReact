pipeline {
  agent any
  triggers { pollSCM('H/2 * * * *') }
  options { disableConcurrentBuilds(); timestamps() }
  environment {
    AWS_REGION = 'ap-south-1'
    CLUSTER    = 'blog-cluster'
    TRIVY      = 'docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v trivy-cache:/root/.cache/ aquasec/trivy:0.69.3'
  }
  stages {
    stage('Checkout') { steps { checkout scm } }

    stage('Build') {
      steps {
        sh 'docker run --rm -u $(id -u):$(id -g) -e HOME=/tmp -v "$WORKSPACE:/src" -w /src/backend node:24-alpine npm ci'
        sh 'docker run --rm -u $(id -u):$(id -g) -e HOME=/tmp -v "$WORKSPACE:/src" -w /src/frontend node:24-alpine sh -c "npm ci && npm run build"'
      }
    }

    stage('Test') {
      steps {
        sh 'docker run --rm -u $(id -u):$(id -g) -e HOME=/tmp -v "$WORKSPACE:/src" -w /src/backend node:24-alpine npm test'
        sh 'sed -i "s#^SF:#SF:backend/#" backend/coverage/lcov.info'
      }
    }

    stage('SonarQube Analysis') {
      steps {
        script {
          def scannerHome = tool 'sonar-scanner'
          withSonarQubeEnv('sonarqube') { sh "${scannerHome}/bin/sonar-scanner" }
        }
      }
    }

    stage('Quality Gate') {
      steps { timeout(time: 10, unit: 'MINUTES') { waitForQualityGate abortPipeline: true } }
    }

    stage('Docker Build and Versioning') {
      steps {
        script {
          env.TAG = "${env.BUILD_NUMBER}-${env.GIT_COMMIT.take(7)}"
          def acc = sh(script: 'aws sts get-caller-identity --query Account --output text', returnStdout: true).trim()
          env.REG = "${acc}.dkr.ecr.${env.AWS_REGION}.amazonaws.com"
        }
        sh 'for s in backend frontend; do docker build --pull -t $REG/blogapp-$s:$TAG ./$s; done'
      }
    }

    stage('Trivy Scan') {
      steps {
        sh 'for s in backend frontend; do $TRIVY image --severity HIGH,CRITICAL $REG/blogapp-$s:$TAG > trivy-$s.txt; done'
        sh 'for s in backend frontend; do $TRIVY image --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 $REG/blogapp-$s:$TAG; done'
      }
    }

    stage('Push to ECR and Nexus') {
      steps {
        withCredentials([usernamePassword(credentialsId: 'nexus-creds', usernameVariable: 'NU', passwordVariable: 'NP')]) {
          sh '''
            aws ecr get-login-password --region $AWS_REGION | docker login -u AWS --password-stdin $REG
            echo "$NP" | docker login -u "$NU" --password-stdin localhost:8082
            for s in backend frontend; do
              docker push $REG/blogapp-$s:$TAG
              docker tag $REG/blogapp-$s:$TAG localhost:8082/blogapp-$s:$TAG
              docker push localhost:8082/blogapp-$s:$TAG
            done
          '''
        }
      }
    }

    stage('Deploy to EKS') {
      steps {
        sh '''
          aws eks update-kubeconfig --name $CLUSTER --region $AWS_REGION
          sed "s|IMAGE_BACKEND|$REG/blogapp-backend:$TAG|" k8s/app/backend.yaml | kubectl apply -f -
          sed "s|IMAGE_FRONTEND|$REG/blogapp-frontend:$TAG|" k8s/app/frontend.yaml | kubectl apply -f -
        '''
      }
    }

    stage('Deployment Validation') {
      steps {
        sh '''
          for d in backend frontend; do
            kubectl rollout status deploy/$d -n blogapp --timeout=300s || { kubectl rollout undo deploy/$d -n blogapp; exit 1; }
          done
          URL=$(kubectl get ingress blogapp-ingress -n blogapp -o jsonpath='{.status.loadBalancer.ingress[0].hostname}')
          curl -fsS --retry 10 --retry-delay 10 --retry-all-errors http://$URL/api/posts > /dev/null
          echo "Deployed $TAG and verified http://$URL"
        '''
      }
    }
  }
  post { always { archiveArtifacts artifacts: 'trivy-*.txt', allowEmptyArchive: true } }
}
